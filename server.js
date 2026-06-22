const express = require('express');
const cors = require('cors');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { getProxy, runYtDlp, getProxyStatus } = require('./proxy');
const { scrapeInstagramPost } = require('./instagram-scraper');
const app = express();
const PORT = process.env.PORT || 3001;
const TEMP_DIR = process.env.TEMP_DIR || path.join(__dirname, 'temp');

// Caches
const videoCache = new Map();
const CACHE_TTL = 3600000; // 1 hour
const thumbnailCache = new Map();
const THUMBNAIL_TTL = 86400000; // 24 hours

// Binary paths - use environment variables for cross-platform support
// In Docker/Linux: defaults to 'yt-dlp' and 'ffmpeg' in PATH
// On Windows/development: set via .env file
const YT_DLP_PATH = process.env.YT_DLP_PATH || 'yt-dlp';
// Find ffmpeg - check common locations if not in PATH
const FFMPEG_PATH = process.env.FFMPEG_PATH || (() => {
    const commonPaths = [
        'C:\\Users\\BEAST\\Downloads\\saveweb2zip-com-vdraw-ai\\beast-downloader\\ffmpeg\\bin\\ffmpeg.exe',
        'C:\\ffmpeg\\ffmpeg.exe',
        path.join(__dirname, 'ffmpeg', 'ffmpeg.exe'),
        path.join(__dirname, 'ffmpeg', 'bin', 'ffmpeg.exe'),
        'ffmpeg'
    ];
    for (const p of commonPaths) {
        if (fs.existsSync(p)) return p;
    }
    return 'ffmpeg';
})();

// Ensure temp directory exists for cleanup
if (!fs.existsSync(TEMP_DIR)) {
    fs.mkdirSync(TEMP_DIR, { recursive: true });
}

// Security headers - MUST be first to apply to all routes
app.use((req, res, next) => {
    // Remove X-Powered-By header to hide tech stack
    res.removeHeader('X-Powered-By');
    
    // Security headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    
    // HSTS (only in production/HTTPS environments)
    if (process.env.NODE_ENV === 'production' || process.env.USE_HSTS === 'true') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    
    // CSP - allow necessary resources
    const csp = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com",
        "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com",
        "img-src 'self' data: https: http:",
        "font-src 'self' https://cdnjs.cloudflare.com https://fonts.gstatic.com",
        "connect-src 'self' http://localhost:* http://127.0.0.1:*",
        "frame-ancestors 'self'"
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);
    
    next();
});

// Middleware
// CORS is enabled globally to allow cross-origin requests from the frontend
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health check endpoint (for Render load balancer)
app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Root health check
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use(express.static(path.join(__dirname, 'public')));

// Rate limiting
const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: { error: 'Too many requests, please try again later.' }
});
app.use('/api/', limiter);

// ─── Instagram Post Info — extract images from Instagram posts ───────────────
// Uses ultra-igdl for fast, reliable Instagram media extraction
app.post('/api/instagram-info', async (req, res) => {
    const { url } = req.body;

    if (!url) {
        return res.status(400).json({ error: 'URL is required' });
    }

    try {
        const postData = await scrapeInstagramPost(url);

        const images = (postData.images || []).map((img, index) => ({
            id: img.id || `${index}`,
            url: img.url,
            thumbnail: img.thumbnail || img.url,
            width: img.width || 0,
            height: img.height || 0,
            title: img.title || `Image ${index + 1}`,
            filesize: 0,
            ext: 'jpg'
        }));

        if (images.length === 0) {
            throw new Error('No images found in this Instagram post');
        }

        const displayTitle = postData.description || postData.title || 'Instagram Post';

        res.json({
            type: 'instagram',
            title: displayTitle,
            thumbnail: images[images.length - 1].thumbnail || images[0].thumbnail,
            uploader: postData.uploader || 'Instagram',
            uploaderUrl: postData.uploaderUrl || '',
            description: postData.description || '',
            viewCount: 0,
            likeCount: 0,
            duration: 0,
            images: images,
            imageCount: images.length
        });

    } catch (error) {
        console.error('Error fetching Instagram info:', error.message);
        let errorMsg = 'Failed to fetch Instagram post. ';
        const errStr = error.message || '';
        if (errStr.includes('404') || errStr.includes('not found')) {
            errorMsg += 'This post does not exist or has been removed.';
        } else if (errStr.includes('private') || errStr.includes('login')) {
            errorMsg += 'This post is private. Make sure the Instagram account is public.';
        } else {
            errorMsg += errStr;
        }
        res.status(500).json({
            error: errorMsg,
            details: error.message
        });
    }
});

// ─── Thumbnail proxy — serves images with proper headers for Instagram CDN ──
app.get('/api/thumbnail', async (req, res) => {
    const { url } = req.query;
    
    if (!url) {
        return res.status(400).json({ error: 'URL is required' });
    }

    const decodedUrl = decodeURIComponent(url);

    // Check cache
    const cached = thumbnailCache.get(decodedUrl);
    if (cached && Date.now() - cached.timestamp < THUMBNAIL_TTL) {
        res.setHeader('Content-Type', cached.type);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(cached.data);
    }

    try {
        const https = require('https');
        const http = require('http');
        
        const parsedUrl = new URL(decodedUrl);
        const protocol = parsedUrl.protocol === 'https:' ? https : http;
        
        const options = {
            hostname: parsedUrl.hostname,
            path: parsedUrl.pathname + parsedUrl.search,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
                'Referer': 'https://www.instagram.com/',
                'Origin': 'https://www.instagram.com'
            }
        };

        protocol.get(options, (imgRes) => {
            if (imgRes.statusCode >= 300 && imgRes.statusCode < 400 && imgRes.headers.location) {
                const redirectUrl = imgRes.headers.location.startsWith('http')
                    ? imgRes.headers.location
                    : new URL(imgRes.headers.location, decodedUrl).href;
                res.redirect(redirectUrl);
                return;
            }

            if (imgRes.statusCode !== 200) {
                return res.status(502).json({ error: `Image server returned status ${imgRes.statusCode}` });
            }

            const contentType = imgRes.headers['content-type'] || 'image/jpeg';
            const chunks = [];
            imgRes.on('data', chunk => chunks.push(chunk));
            imgRes.on('end', () => {
                const buffer = Buffer.concat(chunks);
                // Cache the thumbnail
                thumbnailCache.set(decodedUrl, { data: buffer, type: contentType, timestamp: Date.now() });
                res.setHeader('Content-Type', contentType);
                res.setHeader('Cache-Control', 'public, max-age=86400');
                res.send(buffer);
            });
        }).on('error', (err) => {
            res.status(502).json({ error: 'Failed to fetch thumbnail', details: err.message });
        });

    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch thumbnail', details: error.message });
    }
});

// ─── Instagram Image Download — proxy download a single image ───────────────
app.post('/api/instagram-download', async (req, res) => {
    const { imageUrl, filename } = req.body;

    if (!imageUrl) {
        return res.status(400).json({ error: 'Image URL is required' });
    }

    try {
        const https = require('https');
        const http = require('http');

        const safeFilename = (filename || 'instagram-image.jpg').replace(/[<>:"/\\|?*]/g, '_');
        const ext = (safeFilename.split('.').pop() || 'jpg').toLowerCase();

        const contentTypeMap = {
            'jpg': 'image/jpeg',
            'jpeg': 'image/jpeg',
            'png': 'image/png',
            'webp': 'image/webp',
            'gif': 'image/gif'
        };
        const contentType = contentTypeMap[ext] || 'application/octet-stream';

        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
        res.setHeader('X-Filename', encodeURIComponent(safeFilename));

        // Download and stream the image with retry logic
        const maxRedirects = 5;
        let redirectCount = 0;

        function doDownload(urlToFetch) {
            const proto = urlToFetch.startsWith('https') ? https : http;
            const options = {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.9',
                    'Referer': 'https://www.instagram.com/'
                }
            };

            proto.get(urlToFetch, options, (imgRes) => {
                // Handle redirects
                if (imgRes.statusCode >= 300 && imgRes.statusCode < 400 && imgRes.headers.location) {
                    if (redirectCount++ >= maxRedirects) {
                        return respondError(502, 'Too many redirects');
                    }
                    const redirectUrl = imgRes.headers.location.startsWith('http')
                        ? imgRes.headers.location
                        : new URL(imgRes.headers.location, urlToFetch).href;
                    doDownload(redirectUrl);
                    return;
                }

                if (imgRes.statusCode !== 200) {
                    return respondError(502, `Image server returned status ${imgRes.statusCode}`);
                }

                const totalSize = parseInt(imgRes.headers['content-length'] || '0', 10);
                if (totalSize > 0) res.setHeader('Content-Length', totalSize);
                imgRes.pipe(res);
            }).on('error', (err) => {
                if (!res.headersSent) respondError(502, err.message);
            });
        }

        function respondError(status, msg) {
            if (!res.headersSent) {
                res.status(status).json({ error: 'Failed to download image', details: msg });
            }
        }

        doDownload(imageUrl);

    } catch (error) {
        console.error('Instagram download error:', error.message);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Download failed', details: error.message });
        }
    }
});

// ─── Get available formats for a URL ──────────────────────────────────────────
// Uses runYtDlp which handles smart proxy rotation, retries, and fallback to direct.
app.post('/api/formats', async (req, res) => {
    const { url } = req.body;

    if (!url) {
        return res.status(400).json({ error: 'URL is required' });
    }

    try {
        // Check cache first
        const cached = videoCache.get(url);
        if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
            return res.json(cached.data);
        }

        // runYtDlp handles proxy selection, retries across proxies, and fallback to direct
        const result = await runYtDlp(url, ['-J', '--no-download'], 'formats', YT_DLP_PATH);

        const data = JSON.parse(result);

        // Extract format information — only send what the frontend needs
        const mapFormat = f => ({
            formatId: f.format_id,
            ext: f.ext,
            quality: f.height ? `${f.height}p` : (f.abr ? `${Math.round(f.abr)}kbps` : 'audio'),
            filesize: f.filesize || f.filesize_approx || 0,
            formatNote: f.format_note || '',
            vcodec: f.vcodec || 'none',
            acodec: f.acodec || 'none',
            fps: f.fps || 0,
        });

        const allFormats = (data.formats || []).map(mapFormat);

        const grouped = {
            videoOnly: allFormats.filter(f => f.vcodec !== 'none' && f.acodec === 'none'),
            videoWithAudio: allFormats.filter(f => f.vcodec !== 'none' && f.acodec !== 'none'),
            audioOnly: allFormats.filter(f => f.vcodec === 'none' && f.acodec !== 'none'),
        };

        const minimalData = {
            title: data.description || data.title || 'Unknown',
            thumbnail: data.thumbnail || '',
            duration: data.duration || 0,
            uploader: data.uploader || 'Unknown',
            viewCount: data.view_count || 0,
            likeCount: data.like_count || 0,
            commentCount: data.comment_count || 0,
            formats: grouped,
        };

        // Cache the result
        videoCache.set(url, { data: minimalData, timestamp: Date.now() });

        res.json(minimalData);
    } catch (error) {
        console.error('Error fetching formats:', error.message);
        res.status(500).json({
            error: 'Failed to fetch video information',
            details: error.message
        });
    }
});

// ─── Proxy health status endpoint ─────────────────────────────────────────────
app.get('/api/proxy-status', (req, res) => {
    const status = getProxyStatus();
    res.json({
        enabled: require('./config.js').PROXY_CONFIG.enabled,
        proxies: status,
    });
});

// ─── Download video (GET) — for mobile/native browser downloads ──────────────
// Accepts query parameters so mobile browsers can trigger native download
// without blob/HTTPS security restrictions.
app.get('/api/download', async (req, res) => {
    let { url, formatId, type, ext, hasAudio } = req.query;
    
    // The URL parameter may be double-encoded from the query string.
    // Try to decode it properly to handle URLs with special chars like &, ?, =
    if (url) {
        url = decodeURIComponent(url);
        // Handle cases where decodeURIComponent was already applied (double-encoding)
        if (url.includes('%')) {
            try { url = decodeURIComponent(url); } catch(e) {}
        }
    }

    if (!url || !formatId) {
        return res.status(400).json({ error: 'URL and format ID are required' });
    }

    try {
        // Get video info for filename (with smart proxy + fallback)
        const infoResult = await runYtDlp(url, ['--print', 'filename', '-o', '%(title)s.%(ext)s'], 'download-info', YT_DLP_PATH);

        let filename = infoResult.trim().replace(/[<>:"/\\|?*]/g, '');

        // Build yt-dlp format argument
        let formatArg;
        let finalExtension;
        let useRecode = false;
        const audioExt = ext || 'm4a';

        if (type === 'audio') {
            if (formatId === 'bestaudio[ext=mp3]') {
                formatArg = 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best';
                finalExtension = 'mp3';
                useRecode = true;
            } else {
                formatArg = `${formatId}/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best`;
                finalExtension = audioExt;
            }
        } else if (type === 'video' || type === 'best') {
            if (type === 'video') {
                // Format already has audio — download directly
                formatArg = formatId;
            } else {
                // Video-only format — merge with best audio
                formatArg = `${formatId}+bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best`;
            }
            // Always output as mp4
            finalExtension = 'mp4';
        } else {
            formatArg = formatId;
            finalExtension = ext || 'mp4';
        }

        filename = filename.replace(/\.[^.]+$/, '') + '.' + finalExtension;

        const tempId = crypto.randomBytes(8).toString('hex');
        const tempFilepath = path.join(TEMP_DIR, `${tempId}_${filename}`);

        const safeFilename = filename.replace(/[<>:"/\\|?*]/g, '_');
        let contentType;
        if (finalExtension === 'mp3') contentType = 'audio/mpeg';
        else if (finalExtension === 'mp4') contentType = 'video/mp4';
        else if (finalExtension === 'm4a') contentType = 'audio/mp4';
        else if (finalExtension === 'webm') contentType = 'video/webm';
        else if (finalExtension === '3gp') contentType = 'video/3gpp';
        else contentType = 'application/octet-stream';

        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
        res.setHeader('X-Filename', encodeURIComponent(safeFilename));

        const baseYtArgs = [
            '-f', formatArg,
            '-o', tempFilepath,
            '--no-playlist',
            '--progress',
            '--newline',
            '--ffmpeg-location', FFMPEG_PATH,
            '--embed-metadata',      // Preserve video metadata (title, uploader, etc.)
            '--compat-options', 'no-keep-empty-fragments',  // Avoid corrupted output from empty fragments
        ];

        // Only use --merge-output-format when actually merging video+audio (type='best').
        // When type='video', the format already has audio — no merge needed.
        // --recode-video is only used for audio → MP3 conversion.
        if (useRecode && type === 'audio') {
            baseYtArgs.push('--recode-video', finalExtension);
        } else if (type === 'best') {
            baseYtArgs.push('--merge-output-format', 'mp4');
        }

        baseYtArgs.push(url);

        function cleanupTempFiles() {
            try {
                const tempFiles = fs.readdirSync(TEMP_DIR).filter(f => f.startsWith(tempId));
                tempFiles.forEach(f => fs.unlink(path.join(TEMP_DIR, f), () => {}));
            } catch (_) {}
        }

        function streamFileToClient() {
            let actualFilepath = tempFilepath;
            let actualFilename = filename;
            try {
                const tempFiles = fs.readdirSync(TEMP_DIR)
                    .filter(f => f.startsWith(tempId))
                    .sort((a, b) => b.length - a.length);
                if (tempFiles.length > 0) {
                    actualFilepath = path.join(TEMP_DIR, tempFiles[0]);
                    actualFilename = tempFiles[0].replace(`${tempId}_`, '');
                }

                // ── Handle audio-only output when video was requested ──
                // yt-dlp sometimes downloads audio-only (m4a/webm) even when a video
                // format + audio was requested. This happens with DASH streams where
                // the format chain resolves unexpectedly. We serve the file as-is with
                // correct content-type rather than trying to re-wrap (which fails because
                // pure audio can't be put into an mp4 container without a video track).
                const actualExt = path.extname(actualFilename).toLowerCase();
                if (actualExt === '.m4a' && finalExtension === 'mp4') {
                    // We can't wrap pure AAC audio into MP4 with -c copy (no video track).
                    // Instead, serve as audio/mp4 which plays correctly in all browsers.
                    console.log(`[download] Output is audio-only (.m4a), serving as audio/mp4`);
                    res.setHeader('Content-Type', 'audio/mp4');
                    // Update filename extension to match content
                    const audioFilename = actualFilename.replace(/\.[^.]+$/, '.m4a');
                    actualFilename = audioFilename;
                    const finalSafeFilename = audioFilename.replace(/[<>:"/\\|?*]/g, '_');
                    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(finalSafeFilename)}`);
                    res.setHeader('X-Filename', encodeURIComponent(finalSafeFilename));
                }

                const stats = fs.statSync(actualFilepath);
                const finalSafeFilename = actualFilename.replace(/[<>:"/\\|?*]/g, '_');
                res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(finalSafeFilename)}`);
                res.setHeader('X-Filename', encodeURIComponent(finalSafeFilename));
                const readStream = fs.createReadStream(actualFilepath);
                readStream.on('open', () => {
                    res.setHeader('Content-Length', stats.size);
                    res.setHeader('X-Filesize', stats.size);
                });
                readStream.on('error', (err) => {
                    if (!res.headersSent) res.status(500).json({ error: 'Failed to stream file', details: err.message });
                });
                res.on('finish', () => fs.unlink(actualFilepath, (err) => {
                    if (err) console.error('Failed to delete temp file:', err.message);
                }));
                readStream.pipe(res);
            } catch (err) {
                if (!res.headersSent) res.status(500).json({ error: 'Download failed — no output file produced', details: err.message });
                cleanupTempFiles();
            }
        }

        function spawnDownload(proxyUrl) {
            const args = [...baseYtArgs];
            if (proxyUrl) {
                args.splice(args.indexOf(url), 0, '--proxy', proxyUrl);
            }
            const proc = spawn(YT_DLP_PATH, args);
            let errorData = '';
            proc.stderr.on('data', (data) => { errorData += data.toString(); });
            return { proc, getError: () => errorData };
        }

        const dlProxy = await getProxy();

        if (dlProxy) {
            const { proc, getError } = spawnDownload(dlProxy);
            proc.on('error', (err) => {
                if (!res.headersSent) res.status(500).json({ error: 'Failed to start download process', details: err.message });
            });
            proc.on('close', (code) => {
                if (code === 0) { streamFileToClient(); }
                else {
                    const retry = spawnDownload(null);
                    retry.proc.on('error', (err) => {
                        cleanupTempFiles();
                        if (!res.headersSent) res.status(500).json({ error: 'Failed to start download process', details: err.message });
                    });
                    retry.proc.on('close', (retryCode) => {
                        if (retryCode === 0) { streamFileToClient(); }
                        else {
                            cleanupTempFiles();
                            if (!res.headersSent) res.status(500).json({ error: 'Download failed', details: retry.getError() || getError() || 'Unknown error' });
                        }
                    });
                }
            });
        } else {
            const { proc, getError } = spawnDownload(null);
            proc.on('error', (err) => {
                if (!res.headersSent) res.status(500).json({ error: 'Failed to start download process', details: err.message });
            });
            proc.on('close', (code) => {
                if (code === 0) { streamFileToClient(); }
                else {
                    cleanupTempFiles();
                    if (!res.headersSent) res.status(500).json({ error: 'Download failed', details: getError() || 'Unknown error' });
                }
            });
        }
    } catch (error) {
        console.error('Download error:', error.message);
        if (!res.headersSent) res.status(500).json({ error: 'Download failed', details: error.message });
    }
});

// ─── Download video (POST) — for desktop streaming with progress ─────────────
app.post('/api/download', async (req, res) => {
    const { url, formatId, type, ext, hasAudio } = req.body;

    if (!url || !formatId) {
        return res.status(400).json({ error: 'URL and format ID are required' });
    }

    try {
        // Get video info for filename (with smart proxy + fallback)
        const infoResult = await runYtDlp(url, ['--print', 'filename', '-o', '%(title)s.%(ext)s'], 'download-info', YT_DLP_PATH);

        let filename = infoResult.trim().replace(/[<>:"/\\|?*]/g, '');

        // Build yt-dlp format argument
        let formatArg;
        let finalExtension;
        let useRecode = false;
        const audioExt = ext || 'm4a';

        if (type === 'audio') {
            if (formatId === 'bestaudio[ext=mp3]') {
                // bestaudio[ext=mp3] never matches — yt-dlp downloads raw audio, not pre-encoded MP3s
                // Download best audio and recode to MP3 via ffmpeg
                // Broaden fallback chain: m4a → webm → any audio (many videos lack m4a)
                formatArg = 'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best';
                finalExtension = 'mp3';
                useRecode = true;
            } else {
                // Broaden fallback chain for better mobile compatibility
                formatArg = `${formatId}/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best`;
                finalExtension = audioExt;
            }
        } else if (type === 'video' || type === 'best') {
            // For video downloads, just use the format ID directly.
            // If the format already has audio (videoWithAudio), no merge needed.
            // If video-only (best), add bestaudio fallback to get audio.
            // Using +bestaudio on formats that already have audio is a no-op,
            // but can cause issues with DASH streams on some platforms.
            if (type === 'video') {
                // Format already has audio — download directly, no merge needed
                formatArg = formatId;
            } else {
                // Video-only format — merge with best audio
                formatArg = `${formatId}+bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best`;
            }
            // Always output as mp4 — most compatible container for merged streams
            finalExtension = 'mp4';
        } else {
            formatArg = formatId;
            finalExtension = ext || 'mp4';
        }

        // Force the filename extension to match the target output format
        filename = filename.replace(/\.[^.]+$/, '') + '.' + finalExtension;

        // Use a temp file path (unique per request)
        const tempId = crypto.randomBytes(8).toString('hex');
        const tempFilepath = path.join(TEMP_DIR, `${tempId}_${filename}`);

        // Set response headers for file download
        const safeFilename = filename.replace(/[<>:"/\\|?*]/g, '_');
        let contentType;
        if (finalExtension === 'mp3') {
            contentType = 'audio/mpeg';
        } else if (finalExtension === 'mp4') {
            contentType = 'video/mp4';
        } else if (finalExtension === 'm4a') {
            contentType = 'audio/mp4';
        } else if (finalExtension === 'webm') {
            contentType = 'video/webm';
        } else if (finalExtension === '3gp') {
            contentType = 'video/3gpp';
        } else {
            contentType = 'application/octet-stream';
        }
        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
        res.setHeader('X-Filename', encodeURIComponent(safeFilename));

        // Build base yt-dlp arguments (proxy will be added per-attempt)
        const baseYtArgs = [
            '-f', formatArg,
            '-o', tempFilepath,
            '--no-playlist',
            '--ffmpeg-location', FFMPEG_PATH,
        ];

        // Only use --merge-output-format when actually merging video+audio (type='best').
        // When type='video', the format already has audio — no merge needed.
        if (useRecode && type === 'audio') {
            baseYtArgs.push('--recode-video', finalExtension);
        } else if (type === 'best') {
            baseYtArgs.push('--merge-output-format', 'mp4');
        }

        baseYtArgs.push(url);

        // ── Helper: clean up temp files for this request ──
        function cleanupTempFiles() {
            try {
                const tempFiles = fs.readdirSync(TEMP_DIR).filter(f => f.startsWith(tempId));
                tempFiles.forEach(f => {
                    fs.unlink(path.join(TEMP_DIR, f), () => {});
                });
            } catch (_) {}
        }

        // ── Helper: actually stream file to response ──
        function streamResponse(filepath, displayFilename) {
            try {
                const stats = fs.statSync(filepath);
                console.log(`[download] Serving file: ${filepath} (${stats.size} bytes)`);
                const readStream = fs.createReadStream(filepath);
                const finalSafeFilename = displayFilename.replace(/[<>:"/\\|?*]/g, '_');
                res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(finalSafeFilename)}`);
                res.setHeader('X-Filename', encodeURIComponent(finalSafeFilename));
                readStream.on('open', () => {
                    res.setHeader('Content-Length', stats.size);
                    res.setHeader('X-Filesize', stats.size);
                });
                readStream.on('error', (err) => {
                    console.error('Stream error:', err.message);
                    if (!res.headersSent) res.status(500).json({ error: 'Failed to stream file', details: err.message });
                });
                res.on('finish', () => fs.unlink(filepath, (err) => {
                    if (err) console.error('Failed to delete temp file:', err.message);
                }));
                readStream.pipe(res);
            } catch (err) {
                console.error('File access error:', err.message);
                if (!res.headersSent) res.status(500).json({ error: 'Download failed — no output file produced', details: err.message });
                cleanupTempFiles();
            }
        }

        // ── Helper: stream downloaded file to client ──
        function streamFileToClient() {
            let actualFilepath = tempFilepath;
            let actualFilename = filename;

            try {
                const tempFiles = fs.readdirSync(TEMP_DIR)
                    .filter(f => f.startsWith(tempId))
                    .sort((a, b) => b.length - a.length);

                if (tempFiles.length > 0) {
                    actualFilepath = path.join(TEMP_DIR, tempFiles[0]);
                    actualFilename = tempFiles[0].replace(`${tempId}_`, '');
                }

                // ── If output is audio-only (m4a) instead of mp4 video ──
                // yt-dlp sometimes downloads audio-only even when a video format is requested.
                // This happens with DASH streams. Instead of trying to wrap audio into mp4
                // (which fails with -c copy since there's no video track), we serve it as
                // audio/mp4 which plays correctly in all browsers.
                const actualExt = path.extname(actualFilename).toLowerCase();
                if (actualExt === '.m4a' && finalExtension === 'mp4') {
                    console.log(`[download] Output is audio-only (.m4a), serving as audio/mp4`);
                    res.setHeader('Content-Type', 'audio/mp4');
                    // Update filename to .m4a to match actual content
                    const audioFilename = actualFilename.replace(/\.[^.]+$/, '.m4a');
                    streamResponse(actualFilepath, audioFilename);
                    return;
                }

                streamResponse(actualFilepath, actualFilename);
            } catch (err) {
                console.error('File access error:', err.message);
                if (!res.headersSent) res.status(500).json({ error: 'Download failed — no output file produced', details: err.message });
                cleanupTempFiles();
            }
        }

        // ── Helper: spawn yt-dlp download process ──
        function spawnDownload(proxyUrl) {
            const args = [...baseYtArgs];
            if (proxyUrl) {
                args.splice(args.indexOf(url), 0, '--proxy', proxyUrl);
            }
            const proc = spawn(YT_DLP_PATH, args);
            let errorData = '';
            proc.stderr.on('data', (data) => { errorData += data.toString(); });
            return { proc, getError: () => errorData };
        }

        // ── Download strategy: proxy first, then direct fallback ──
        const dlProxy = await getProxy();

        if (dlProxy) {
            console.log(`[proxy:download] Attempting download with proxy: ${dlProxy.replace(/\/\/[^@]+@/, '//***:***@')}`);

            const { proc, getError } = spawnDownload(dlProxy);

            proc.on('error', (err) => {
                if (!res.headersSent) {
                    res.status(500).json({ error: 'Failed to start download process', details: err.message });
                }
            });

            proc.on('close', (code) => {
                if (code === 0) {
                    streamFileToClient();
                } else {
                    // Proxy failed — retry WITHOUT proxy (direct connection)
                    console.log('[proxy:download] Download failed with proxy, retrying WITHOUT proxy...');

                    const retry = spawnDownload(null);

                    retry.proc.on('error', (err) => {
                        cleanupTempFiles();
                        if (!res.headersSent) {
                            res.status(500).json({ error: 'Failed to start download process', details: err.message });
                        }
                    });

                    retry.proc.on('close', (retryCode) => {
                        if (retryCode === 0) {
                            streamFileToClient();
                        } else {
                            cleanupTempFiles();
                            if (!res.headersSent) {
                                res.status(500).json({
                                    error: 'Download failed with and without proxy',
                                    details: retry.getError() || getError() || 'Unknown error'
                                });
                            }
                        }
                    });
                }
            });
        } else {
            // No proxy configured — run direct
            console.log('[download] No proxy, running download directly');
            const { proc, getError } = spawnDownload(null);

            proc.on('error', (err) => {
                if (!res.headersSent) {
                    res.status(500).json({ error: 'Failed to start download process', details: err.message });
                }
            });

            proc.on('close', (code) => {
                if (code === 0) {
                    streamFileToClient();
                } else {
                    cleanupTempFiles();
                    if (!res.headersSent) {
                        res.status(500).json({
                            error: 'Download failed',
                            details: getError() || 'Unknown error'
                        });
                    }
                }
            });
        }

    } catch (error) {
        console.error('Download error:', error.message);
        if (!res.headersSent) {
            res.status(500).json({ error: 'Download failed', details: error.message });
        }
    }
});

// Clean up old temp files periodically (every 10 minutes) - async to avoid blocking
setInterval(async () => {
    try {
        const files = await fs.promises.readdir(TEMP_DIR);
        const now = Date.now();
        const deletePromises = files.map(async (file) => {
            const filepath = path.join(TEMP_DIR, file);
            try {
                const stats = await fs.promises.stat(filepath);
                // Delete temp files older than 5 minutes
                if (now - stats.mtimeMs > 5 * 60 * 1000) {
                    await fs.promises.unlink(filepath);
                    console.log(`Cleaned up old temp file: ${file}`);
                }
            } catch (_) {
                // Ignore individual file errors (permission issues, race conditions, etc.)
            }
        });
        await Promise.allSettled(deletePromises);
    } catch (err) {
        console.error('Cleanup error:', err.message);
    }
}, 10 * 60 * 1000);

app.listen(PORT, () => {
    console.log(`🎥 Video Downloader server running at http://localhost:${PORT}`);
    console.log(`📁 Temp directory: ${TEMP_DIR}`);
});