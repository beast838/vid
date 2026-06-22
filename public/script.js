// State
let currentData = null;
let currentTab = 'best';
let downloadController = null; // AbortController for download
const formatCache = new Map(); // Cache rendered formats per tab
let lastRenderedData = null; // Prevent unnecessary re-renders
let lastProgressUpdate = 0;
const PROGRESS_THROTTLE_MS = 100;

// DOM Elements
const videoUrlInput = document.getElementById('videoUrl');
const fetchBtn = document.getElementById('fetchBtn');
const loading = document.getElementById('loading');
const error = document.getElementById('error');
const errorMessage = document.getElementById('errorMessage');
const results = document.getElementById('results');
const thumbnail = document.getElementById('thumbnail');
const duration = document.getElementById('duration');
const videoTitle = document.getElementById('videoTitle');
const uploader = document.getElementById('uploader');
const views = document.getElementById('views');
const formatList = document.getElementById('formatList');
const downloadModal = document.getElementById('downloadModal');
const progressPercent = document.getElementById('progressPercent');
const downloadStatus = document.getElementById('downloadStatus');
const progressBar = document.getElementById('progressBar');
const successModal = document.getElementById('successModal');
const successFileName = document.getElementById('successFileName');
const downloadLink = document.getElementById('downloadLink');

// Event Listeners
fetchBtn.addEventListener('click', fetchFormats);
// Debounce input to prevent accidental rapid submissions
let inputDebounceTimer = null;
videoUrlInput.addEventListener('input', () => {
    clearError();
});
videoUrlInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        clearTimeout(inputDebounceTimer);
        inputDebounceTimer = setTimeout(fetchFormats, 150);
    }
});

// API Base URL - configure this for deployment
const API_BASE = window.API_BASE_URL || '';

// Current download mode: 'video' or 'post'
let currentDownloadMode = 'video';

// Detect if URL is an Instagram post (photo or carousel)
function isInstagramUrl(url) {
    return /(?:www\.)?instagram\.com\/(p|reel|tv)\//i.test(url);
}

// Switch between Video and Post download modes
function switchDownloadMode(mode) {
    currentDownloadMode = mode;
    
    // Update button active states
    document.querySelectorAll('.mode-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    
    // Update placeholder text
    const input = document.getElementById('videoUrl');
    if (mode === 'video') {
        input.placeholder = 'Paste your video URL here...';
    } else {
        input.placeholder = 'Paste your post URL (e.g. Instagram)...';
    }
    
    // Clear previous results when switching mode
    clearError();
    document.getElementById('results').classList.add('hidden');
    
    // Show format tabs when switching to video mode
    if (mode === 'video') {
        const formatTabs = document.querySelector('.format-tabs');
        if (formatTabs) {
            formatTabs.classList.remove('hidden');
        }
    }
}

// Fetch available formats (or Instagram images)
async function fetchFormats() {
    const url = videoUrlInput.value.trim();
    if (!url) {
        showError('Please enter a video URL');
        return;
    }

    // Disable button and show loading
    fetchBtn.disabled = true;
    fetchBtn.querySelector('.btn-text').textContent = 'Fetching...';
    loading.classList.remove('hidden');
    error.classList.add('hidden');
    results.classList.add('hidden');

    try {
        let data;

        if (currentDownloadMode === 'post') {
            // Post mode → fetch high-quality images from Instagram
            const response = await fetch(`${API_BASE}/api/instagram-info`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url })
            });
            data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || 'Failed to fetch Instagram post');
            }
            currentData = data;
            displayInstagramResults(data);
        } else {
            // Video mode → fetch video formats (works for all platforms including Instagram reels)
            const response = await fetch(`${API_BASE}/api/formats`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url })
            });
            data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || 'Failed to fetch video information');
            }
            currentData = data;
            displayResults(data);
        }
    } catch (err) {
        showError(err.message);
    } finally {
        fetchBtn.disabled = false;
        fetchBtn.querySelector('.btn-text').textContent = 'Fetch';
        loading.classList.add('hidden');
    }
}

// Display Instagram post results (image gallery)
function displayInstagramResults(data) {
    // Set post info - use thumbnail proxy for Instagram CDN URLs
    thumbnail.src = `/api/thumbnail?url=${encodeURIComponent(data.thumbnail)}`;
    thumbnail.onerror = () => {
        thumbnail.src = 'data:image/svg+xml,' + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200"><rect fill="#1a1a2e" width="200" height="200"/><text fill="#E4405F" font-size="40" x="100" y="65" text-anchor="middle" font-family="Arial">📷</text></svg>'
        );
    };
    
    duration.textContent = `${data.imageCount} image${data.imageCount > 1 ? 's' : ''}`;
    videoTitle.textContent = data.title.length > 60 ? data.title.substring(0, 60) + '...' : data.title;
    uploader.textContent = data.uploader;
    views.textContent = 'Instagram Post';

    // Render image gallery
    renderInstagramGallery(data.images);

    // Show results with animation
    results.classList.remove('hidden');
    results.querySelectorAll('.animate-slide-up').forEach(el => {
        el.style.animation = 'none';
        el.offsetHeight;
        el.style.animation = '';
    });

    // Scroll to results after a short delay to ensure DOM is ready
    setTimeout(() => {
        results.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
}

// Render Instagram image gallery with chunked rendering
function renderInstagramGallery(images) {
    if (!images || images.length === 0) {
        formatList.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-image"></i>
                <p>No images found in this post</p>
            </div>
        `;
        return;
    }

    // Hide format tabs (not relevant for images)
    document.querySelector('.format-tabs').classList.add('hidden');

    const CHUNK_SIZE = 10; // Render 10 images at a time
    let currentIndex = 0;

    function renderChunk() {
        const end = Math.min(currentIndex + CHUNK_SIZE, images.length);
        const chunk = images.slice(currentIndex, end);
        
        const fragment = document.createDocumentFragment();
        const gallery = document.createElement('div');
        gallery.className = 'instagram-gallery';

        chunk.forEach((img, i) => {
            const globalIndex = currentIndex + i;
            const dims = img.width && img.height ? `${img.width}×${img.height}` : 'High quality';
            const filesize = img.filesize ? formatBytes(img.filesize) : '';
            const card = document.createElement('div');
            card.className = 'instagram-image-card';
            card.onclick = () => downloadInstagramImage(img.id, encodeURIComponent(img.url), encodeURIComponent(img.title || `Instagram Image ${globalIndex + 1}`), img.ext || 'jpg');
            card.innerHTML = `
                <div class="instagram-image-preview">
                    <img src="/api/thumbnail?url=${encodeURIComponent(img.thumbnail || img.url)}" alt="${img.title || `Image ${globalIndex + 1}`}" loading="lazy" onerror="this.onerror=null;this.src='data:image/svg+xml,' + encodeURIComponent('<svg xmlns=\\'http://www.w3.org/2000/svg\\' width=\\'300\\' height=\\'300\\' viewBox=\\'0 0 300 300\\'><rect fill=\\'#1a1a2e\\' width=\\'300\\' height=\\'300\\'/><text fill=\\'#E4405F\\' font-size=\\'50\\' x=\\'150\\' y=\\'160\\' text-anchor=\\'middle\\' font-family=\\'Arial\\'>📷</text></svg>')">
                    <div class="instagram-image-overlay">
                        <i class="fas fa-download"></i>
                        <span>Download</span>
                    </div>
                </div>
                <div class="instagram-image-info">
                    <span class="image-index">#${globalIndex + 1}</span>
                    <span class="image-dimensions">${dims}</span>
                    ${filesize ? `<span class="image-filesize">${filesize}</span>` : ''}
                </div>
            `;
            gallery.appendChild(card);
        });

        fragment.appendChild(gallery);
        formatList.appendChild(fragment);

        currentIndex = end;
        if (currentIndex < images.length) {
            requestAnimationFrame(renderChunk);
        }
    }

    formatList.innerHTML = `
        <div class="instagram-gallery-header">
            <i class="fab fa-instagram"></i>
            <span>${images.length} image${images.length > 1 ? 's' : ''} available — click to download in best quality</span>
        </div>
    `;

    requestAnimationFrame(renderChunk);
}

// Download a single Instagram image
async function downloadInstagramImage(id, imageUrl, title, ext) {
    const decodedUrl = decodeURIComponent(imageUrl);
    const decodedTitle = decodeURIComponent(title);
    const filename = `${decodedTitle.replace(/[<>:"/\\|?*]/g, '_').substring(0, 80)}.${ext || 'jpg'}`;

    // Show download modal
    downloadModal.classList.remove('hidden');
    progressPercent.textContent = '0%';
    downloadStatus.textContent = 'Downloading image...';
    progressBar.style.width = '0%';
    updateProgressCircle(0);

    downloadController = new AbortController();
    const cancelBtn = document.querySelector('.cancel-btn');
    cancelBtn.onclick = () => {
        if (downloadController) {
            downloadController.abort();
            closeDownloadModal();
        }
    };

    try {
        const response = await fetch(`${API_BASE}/api/instagram-download`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                url: videoUrlInput.value.trim(), 
                imageUrl: decodedUrl, 
                filename 
            }),
            signal: downloadController.signal
        });

        if (!response.ok) {
            const contentType = response.headers.get('content-type');
            if (contentType && contentType.includes('application/json')) {
                const errorData = await response.json();
                throw new Error(errorData.error || errorData.details || 'Download failed');
            }
            throw new Error(`Download failed with status ${response.status}`);
        }

        // Get filename from headers
        const contentDisposition = response.headers.get('Content-Disposition');
        let finalFilename = filename;
        if (contentDisposition) {
            const match = contentDisposition.match(/filename\*?=UTF-8''(.+?)(?:;|$)/) || 
                         contentDisposition.match(/filename="?(.+?)"?$/);
            if (match) {
                finalFilename = decodeURIComponent(match[1].replace(/"/g, '').trim());
            }
        }

        const contentLength = response.headers.get('Content-Length');
        const totalBytes = contentLength ? parseInt(contentLength) : 0;

        downloadStatus.textContent = 'Downloading to your browser...';

        const reader = response.body.getReader();
        const chunks = [];
        let receivedBytes = 0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            receivedBytes += value.length;

            if (totalBytes > 0) {
                const percent = Math.min(100, Math.round((receivedBytes / totalBytes) * 100));
                updateProgressUI(percent, totalBytes, receivedBytes);
            } else {
                progressPercent.textContent = `${formatBytes(receivedBytes)}`;
                progressBar.style.width = '50%';
                downloadStatus.textContent = `Downloading... ${formatBytes(receivedBytes)}`;
            }
        }

        downloadStatus.textContent = 'Saving file...';
        progressPercent.textContent = '100%';
        progressBar.style.width = '100%';
        updateProgressCircle(100);

        const blob = new Blob(chunks, { type: 'application/octet-stream' });
        triggerDownload(blob, finalFilename);

        setTimeout(() => {
            downloadModal.classList.add('hidden');
            showSuccess(finalFilename);
        }, 500);

    } catch (err) {
        if (err.name === 'AbortError') return;
        downloadStatus.textContent = `Error: ${err.message}`;
        downloadStatus.style.color = '#ff4757';
        setTimeout(() => {
            closeDownloadModal();
            downloadStatus.style.color = '';
        }, 2000);
    }
}

// Display results
function displayResults(data) {
    // Set video info - use thumbnail proxy for CDN URLs
    const thumbnailUrl = data.thumbnail || '';
    if (thumbnailUrl) {
        thumbnail.src = `/api/thumbnail?url=${encodeURIComponent(thumbnailUrl)}`;
    } else {
        thumbnail.src = 'data:image/svg+xml,' + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="112" viewBox="0 0 200 112"><rect fill="#1a1a2e" width="200" height="112"/><text fill="#6C5CE7" font-size="40" x="100" y="65" text-anchor="middle" font-family="Arial">🎬</text></svg>'
        );
    }
    thumbnail.onerror = () => {
        thumbnail.src = 'data:image/svg+xml,' + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="112" viewBox="0 0 200 112"><rect fill="#1a1a2e" width="200" height="112"/><text fill="#6C5CE7" font-size="40" x="100" y="65" text-anchor="middle" font-family="Arial">🎬</text></svg>'
        );
    };
    
    duration.textContent = formatDuration(data.duration);
    videoTitle.textContent = data.title;
    uploader.textContent = data.uploader;
    
    // Show views only if count > 0
    const viewsSpan = document.querySelector('.views');
    if (viewsSpan) {
        viewsSpan.style.display = data.viewCount > 0 ? 'flex' : 'none';
        const viewsValue = viewsSpan.querySelector('#views');
        if (viewsValue) {
            viewsValue.textContent = formatNumber(data.viewCount);
        }
    }
    
    // Update likes and comments if available
    const likesContainer = document.getElementById('likesContainer');
    const likesValue = document.getElementById('likesValue');
    const commentsContainer = document.getElementById('commentsContainer');
    const commentsValue = document.getElementById('commentsValue');
    if (likesContainer && likesValue) {
        likesValue.textContent = data.likeCount ? formatNumber(data.likeCount) : '0';
        likesContainer.style.display = data.likeCount ? 'flex' : 'none';
    }
    if (commentsContainer && commentsValue) {
        commentsValue.textContent = data.commentCount ? formatNumber(data.commentCount) : '0';
        commentsContainer.style.display = data.commentCount ? 'flex' : 'none';
    }

    // Clear caches when new data arrives
    formatCache.clear();
    lastRenderedData = null;
    // Render formats
    renderFormats('best');

    // Show results with animation (optimized - single reflow)
    results.classList.remove('hidden');
    requestAnimationFrame(() => {
        results.querySelectorAll('.animate-slide-up').forEach(el => {
            el.style.animation = 'none';
            el.offsetHeight; // Trigger reflow once
            el.style.animation = '';
        });
    });

    // Scroll to results after a short delay to ensure DOM is ready
    setTimeout(() => {
        results.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
}

// Render format options with caching and data-hash check
function renderFormats(tab) {
    currentTab = tab;
    
    if (!currentData) return;

    // Update tabs
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelector(`.tab[data-type="${tab}"]`).classList.add('active');

    // Check if data actually changed (prevent unnecessary re-renders)
    const dataHash = JSON.stringify(currentData?.formats) + tab;
    if (dataHash === lastRenderedData) {
        return; // Skip re-render - data unchanged
    }
    lastRenderedData = dataHash;

    // Use cache if available for this tab
    const cacheKey = tab;
    if (formatCache.has(cacheKey)) {
        formatList.innerHTML = formatCache.get(cacheKey);
        return;
    }

    let formats = [];
    
    switch (tab) {
        case 'best':
            formats = [...currentData.formats.videoWithAudio, ...currentData.formats.videoOnly]
                .filter(f => {
                    const height = parseInt(f.quality) || 0;
                    return height <= 1080;
                })
                .filter((f, i, arr) => arr.findIndex(x => 
                    x.quality === f.quality && x.ext === f.ext && x.vcodec === f.vcodec
                ) === i)
                .sort((a, b) => {
                    const aHeight = parseInt(a.quality) || 0;
                    const bHeight = parseInt(b.quality) || 0;
                    if (bHeight !== aHeight) return bHeight - aHeight;
                    const aHasAudio = a.acodec && a.acodec !== 'none';
                    const bHasAudio = b.acodec && b.acodec !== 'none';
                    if (aHasAudio !== bHasAudio) return aHasAudio ? -1 : 1;
                    return (b.filesize || 0) - (a.filesize || 0);
                });
            break;
        case 'audio':
            formats = currentData.formats.audioOnly
                .filter((f, i, arr) => arr.findIndex(x => 
                    x.quality === f.quality && x.ext === f.ext
                ) === i)
                .sort((a, b) => {
                    const aBits = parseInt(a.quality) || 0;
                    const bBits = parseInt(b.quality) || 0;
                    if (aBits !== bBits) return aBits - bBits;
                    return (b.filesize || 0) - (a.filesize || 0);
                });
            formats.unshift({
                formatId: 'bestaudio[ext=mp3]',
                ext: 'mp3',
                quality: 'MP3',
                filesize: 0,
                formatNote: 'Best quality MP3',
                vcodec: 'none',
                acodec: 'mp3'
            });
            break;
    }

    if (formats.length === 0) {
        formatList.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-search"></i>
                <p>No formats available for this category</p>
            </div>
        `;
        return;
    }

    // Cache the HTML string - build once, not twice
    const html = formats.map(f => {
        const filesize = f.filesize ? formatBytes(f.filesize) : 'Unknown size';
        const isAudio = tab === 'audio';
        const qualityLabel = isAudio ? `${f.quality} audio` : f.quality;
        const hasAudio = f.acodec && f.acodec !== 'none';
        const vcodec = f.vcodec || '';
        let badge = [];
        if (f.formatNote) badge.push(f.formatNote);
        if (f.fps > 30) badge.push(`${f.fps}fps`);
        // Show codec info for video formats to differentiate H.264, AV1, VP9, etc.
        if (tab === 'best' && vcodec && vcodec !== 'none') {
            const codecLabel = vcodec.includes('av01') || vcodec.includes('av1') ? 'AV1'
                : vcodec.includes('vp9') || vcodec.includes('vp09') ? 'VP9'
                : vcodec.includes('h264') || vcodec.includes('avc1') || vcodec.includes('h.264') ? 'H.264'
                : vcodec.includes('hevc') || vcodec.includes('h265') || vcodec.includes('h.265') ? 'H.265'
                : vcodec.includes('vp8') ? 'VP8'
                : '';
            if (codecLabel && !badge.includes(codecLabel)) badge.push(codecLabel);
        }
        // For best tab: mark video-only formats as needing audio merge
        if (tab === 'best' && !hasAudio) {
            badge.push('+ Audio');
        }
        badge = badge.filter(Boolean).join(' + ');
        // On best tab: use 'video' type for formats that already have audio, 'best' for video-only (needs audio merge)
        const downloadType = (tab === 'best' && hasAudio) ? 'video' : tab;

        return `
            <div class="format-item" onclick="startDownload('${f.formatId}', '${downloadType}', '${f.ext}', ${hasAudio})">
                <div class="format-info">
                    <div class="format-quality">
                        ${isAudio ? '<i class="fas fa-music"></i>' : '<i class="fas fa-video"></i>'} 
                        ${qualityLabel}
                    </div>
                    <div class="format-details">
                        <span class="format-size">${filesize}</span>
                        <span class="format-ext">.${f.ext}</span>
                        ${badge ? `<span class="format-badge">${badge}</span>` : ''}
                    </div>
                </div>
                <button class="download-btn-small">
                    <i class="fas fa-download"></i>
                    Download
                </button>
            </div>
        `;
    }).join('');

    formatCache.set(cacheKey, html);
    formatList.innerHTML = html;
}

// Switch between tabs
function switchTab(tab) {
    renderFormats(tab);
}

// ─── Download video: POST to /api/download ─────────────
// Fetches from server, streams to browser, saves file. Stay on page.
async function startDownload(formatId, type, ext = '', hasAudio = false) {
    const url = videoUrlInput.value.trim();
    
    downloadModal.classList.remove('hidden');
    progressPercent.textContent = '0%';
    downloadStatus.textContent = 'Downloading...';
    progressBar.style.width = '0%';
    updateProgressCircle(0);

    downloadController = new AbortController();
    const cancelBtn = document.querySelector('.cancel-btn');
    cancelBtn.onclick = () => {
        if (downloadController) {
            downloadController.abort();
            closeDownloadModal();
        }
    };

    try {
        const response = await fetch(`${API_BASE}/api/download`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url, formatId, type, ext, hasAudio }),
            signal: downloadController.signal
        });

        if (!response.ok) {
            const ct = response.headers.get('content-type');
            if (ct && ct.includes('application/json')) {
                const err = await response.json();
                throw new Error(err.error || err.details || 'Download failed');
            }
            throw new Error(`Download failed`);
        }

        let filename = 'download.' + (ext || 'mp4');
        const cd = response.headers.get('Content-Disposition');
        if (cd) {
            const m = cd.match(/filename\*?=UTF-8''(.+?)(?:;|$)/) || cd.match(/filename="?(.+?)"?$/);
            if (m) filename = decodeURIComponent(m[1].replace(/"/g, '').trim());
        }

        const totalBytes = parseInt(response.headers.get('Content-Length') || '0');
        const reader = response.body.getReader();
        const chunks = [];
        let received = 0;

        let pendingProgressUpdate = null;
        
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            received += value.length;
            
            // Batch DOM updates using requestAnimationFrame
            const now = Date.now();
            if (now - lastProgressUpdate >= PROGRESS_THROTTLE_MS) {
                lastProgressUpdate = now;
                const percent = totalBytes > 0 ? Math.min(100, Math.round((received / totalBytes) * 100)) : null;
                const statusText = totalBytes > 0 ? `Downloading... ${formatBytes(received)} / ${formatBytes(totalBytes)}` : `Downloading... ${formatBytes(received)}`;
                
                if (!pendingProgressUpdate) {
                    pendingProgressUpdate = { percent, statusText };
                    requestAnimationFrame(() => {
                        const update = pendingProgressUpdate;
                        pendingProgressUpdate = null;
                        if (update.percent !== null) {
                            updateProgressUI(update.percent, totalBytes, received);
                        } else {
                            progressPercent.textContent = formatBytes(received);
                            progressBar.style.width = '50%';
                        }
                        downloadStatus.textContent = update.statusText;
                    });
                }
            }
        }

        progressPercent.textContent = '100%';
        progressBar.style.width = '100%';
        updateProgressCircle(100);
        downloadStatus.textContent = 'Saving...';

        const blob = new Blob(chunks);
        const u = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = u;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(u), 10000);
        
        setTimeout(() => { downloadModal.classList.add('hidden'); showSuccess(filename); }, 500);
    } catch (err) {
        if (err.name === 'AbortError') return;
        downloadStatus.textContent = 'Error: ' + err.message;
        downloadStatus.style.color = '#ff4757';
        setTimeout(() => { closeDownloadModal(); downloadStatus.style.color = ''; }, 2000);
    }
}

// Update UI progress
function updateProgressUI(percent, totalBytes, receivedBytes) {
    progressPercent.textContent = `${percent}%`;
    progressBar.style.width = `${percent}%`;
    updateProgressCircle(percent);
    
    const receivedStr = formatBytes(receivedBytes);
    const totalStr = formatBytes(totalBytes);
    downloadStatus.textContent = `Downloading... ${receivedStr} / ${totalStr}`;
}

// Update circular progress
function updateProgressCircle(percent) {
    const circle = document.querySelector('.progress-fill');
    if (circle) {
        const circumference = 282.74;
        const offset = circumference - (percent / 100) * circumference;
        circle.style.strokeDashoffset = offset;
    }
}

// Trigger browser download (for Instagram images only)
function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Clean up the object URL after a delay
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Close download modal
function closeDownloadModal() {
    downloadModal.classList.add('hidden');
    progressPercent.textContent = '0%';
    progressBar.style.width = '0%';
    updateProgressCircle(0);
    downloadStatus.textContent = 'Preparing download...';
    downloadStatus.style.color = '';
    downloadController = null;
}

// Show success modal
function showSuccess(filename) {
    successFileName.textContent = filename;
    successModal.classList.remove('hidden');
}

// Close modals on background click
downloadModal.addEventListener('click', (e) => {
    if (e.target === downloadModal) {
        if (downloadController) {
            downloadController.abort();
        }
        closeDownloadModal();
    }
});

successModal.addEventListener('click', (e) => {
    if (e.target === successModal) {
        resetApp();
    }
});

// Reset app
function resetApp() {
    successModal.classList.add('hidden');
    results.classList.add('hidden');
    videoUrlInput.value = '';
    videoUrlInput.focus();
    currentData = null;
}

// Clear error
function clearError() {
    error.classList.add('hidden');
}

// Show error
function showError(message) {
    errorMessage.textContent = message;
    error.classList.remove('hidden');
    results.classList.add('hidden');
}

// ============================
// NAVIGATION & UI FUNCTIONS
// ============================

// Mobile nav toggle
function toggleNav() {
    const navLinks = document.getElementById('navLinks');
    const navToggle = document.getElementById('navToggle');
    navLinks.classList.toggle('open');
    navToggle.classList.toggle('active');
}

// Close mobile nav when clicking a link
document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', () => {
        document.getElementById('navLinks').classList.remove('open');
        document.getElementById('navToggle').classList.remove('active');
    });
});

// Smooth scroll to section
function scrollToSection(sectionId) {
    const section = document.getElementById(sectionId);
    if (section) {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    // Update active link
    document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
    const activeLink = document.querySelector(`.nav-link[onclick*="${sectionId}"]`);
    if (activeLink) activeLink.classList.add('active');
}

// FAQ accordion toggle
function toggleFaq(btn) {
    const faqItem = btn.parentElement;
    const isActive = faqItem.classList.contains('active');
    
    // Close all other FAQ items
    document.querySelectorAll('.faq-item').forEach(item => {
        item.classList.remove('active');
    });
    
    // Toggle clicked item
    if (!isActive) {
        faqItem.classList.add('active');
    }
}

// Contact form handler
function handleContactForm(event) {
    event.preventDefault();
    const form = event.target;
    const submitBtn = form.querySelector('.contact-submit');
    const originalText = submitBtn.innerHTML;
    
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending...';
    submitBtn.disabled = true;
    
    // Simulate sending (in production, integrate with an email service)
    setTimeout(() => {
        submitBtn.innerHTML = '<i class="fas fa-check"></i> Sent Successfully!';
        submitBtn.style.background = 'linear-gradient(135deg, #00b894, #00D2D3)';
        
        setTimeout(() => {
            form.reset();
            submitBtn.innerHTML = originalText;
            submitBtn.style.background = '';
            submitBtn.disabled = false;
        }, 3000);
    }, 1500);
}

// Utility functions
function formatDuration(seconds) {
    if (!seconds) return '0:00';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    
    if (h > 0) {
        return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatNumber(num) {
    if (!num) return '0';
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toString();
}

function formatBytes(bytes) {
    if (!bytes) return 'Unknown';
    if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + ' GB';
    if (bytes >= 1048576) return (bytes / 1048576).toFixed(2) + ' MB';
    if (bytes >= 1024) return (bytes / 1024).toFixed(2) + ' KB';
    return bytes + ' B';
}