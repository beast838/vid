# VidSnap - Video Downloader

Free, fast, and secure video downloader supporting 100+ platforms including YouTube, Instagram, TikTok, Facebook, and Twitter.

## Features

- Download videos in multiple quality options (144p to 4K)
- Audio-only download (MP3, M4A, etc.)
- Instagram post/image gallery download
- No registration required
- Unlimited downloads
- Privacy-focused (no data storage)
- Mobile-friendly responsive design

## Supported Platforms

YouTube, Facebook, Twitter/X, Instagram, TikTok, Vimeo, Dailymotion, Twitch, and 100+ more.

## Tech Stack

- **Backend**: Node.js, Express
- **Video Processing**: yt-dlp, FFmpeg
- **Frontend**: Vanilla JavaScript, HTML5, CSS3
- **Deployment**: Render (backend), Netlify (frontend)

## Local Development

### Prerequisites

- Node.js >= 18.0.0
- yt-dlp (optional, will auto-detect)
- FFmpeg (optional, will auto-detect)

### Installation

1. Clone the repository:
```bash
git clone <your-repo-url>
cd vidsnap-main
```

2. Install dependencies:
```bash
npm install
```

3. Copy environment variables:
```bash
cp .env.example .env
```

4. Update `.env` with your local paths (if needed):
```env
PORT=3001
TEMP_DIR=./temp
YT_DLP_PATH=yt-dlp  # or path to yt-dlp.exe on Windows
FFMPEG_PATH=ffmpeg  # or path to ffmpeg.exe on Windows
NODE_ENV=development
```

5. Start the server:
```bash
npm start
```

6. Open http://localhost:3001 in your browser

## Deployment

### Deploy Backend to Render

1. **Push to GitHub**: Ensure your code is pushed to a GitHub repository

2. **Create Render Web Service**:
   - Go to [Render Dashboard](https://dashboard.render.com/)
   - Click "New" → "Web Service"
   - Connect your GitHub repository
   - Configure:
     - **Name**: vidsnap-backend
     - **Environment**: Docker
     - **Region**: Singapore (or closest to you)
     - **Plan**: Starter (or higher for production)
   
3. **Environment Variables** (in Render dashboard):
   ```
   PORT=3001
   NODE_ENV=production
   YT_DLP_PATH=yt-dlp
   FFMPEG_PATH=ffmpeg
   USE_HSTS=false
   ```

4. **Disk Storage**:
   - Add disk: `/app/temp`
   - Size: 10 GB (or as needed)

5. **Deploy**: Click "Create Web Service"

6. **Note your Render URL**: e.g., `https://vidsnap-backend.onrender.com`

### Deploy Frontend to Netlify

1. **Update API Base URL**:
   - In `public/index.html`, update line 46:
   ```javascript
   const API_BASE = window.API_BASE_URL || 'https://vidsnap-backend.onrender.com';
   ```
   - Replace with your actual Render backend URL

2. **Deploy to Netlify**:
   - Go to [Netlify Dashboard](https://app.netlify.com/)
   - Click "New site from Git"
   - Connect your GitHub repository
   - Configure:
     - **Branch to deploy**: main (or your branch)
     - **Build command**: `echo 'No build step required'`
     - **Publish directory**: `public`
   
3. **Environment Variables** (optional):
   ```
   API_BASE_URL=https://vidsnap-backend.onrender.com
   ```

4. **Deploy**: Click "Deploy site"

5. **Custom Domain** (optional):
   - Go to Site settings → Domain management
   - Add your custom domain

### Alternative: Deploy Full Stack on Render

If you prefer to deploy everything on Render:

1. Use the provided `render.yaml` Blueprint
2. Click "New" → "Blueprint"
3. Connect your repository
4. Render will automatically configure the service

## Environment Variables

| Variable | Description | Default | Required |
|----------|-------------|---------|----------|
| `PORT` | Server port | 3001 | No (Render sets this) |
| `NODE_ENV` | Environment | development | No |
| `TEMP_DIR` | Temp file directory | ./temp | No |
| `YT_DLP_PATH` | Path to yt-dlp binary | yt-dlp | No |
| `FFMPEG_PATH` | Path to ffmpeg binary | ffmpeg | No |
| `USE_HSTS` | Enable HSTS header | false | No |

## Project Structure

```
vidsnap-main/
├── public/                 # Frontend files
│   ├── index.html         # Main page
│   ├── script.js          # Frontend JavaScript
│   ├── styles.css         # Styles
│   ├── about.html         # About page
│   ├── contact.html       # Contact page
│   ├── terms.html         # Terms of service
│   ├── privacy.html       # Privacy policy
│   ├── copyright.html     # Copyright/DMCA
│   ├── robots.txt         # SEO: crawler instructions
│   └── sitemap.xml        # SEO: sitemap
├── server.js              # Express server
├── instagram-scraper.js   # Instagram post scraper
├── proxy.js               # Proxy management
├── config.js              # Configuration
├── package.json           # Dependencies
├── Dockerfile             # Docker configuration
├── render.yaml            # Render deployment config
├── netlify.toml           # Netlify deployment config
├── .env.example           # Environment variables template
└── README.md              # This file
```

## API Endpoints

- `GET /` - Serve frontend
- `GET /health` - Health check
- `POST /api/formats` - Get available video formats
- `GET /api/download` - Download video (mobile)
- `POST /api/download` - Download video (desktop with progress)
- `POST /api/instagram-info` - Get Instagram post info
- `POST /api/instagram-download` - Download Instagram images
- `GET /api/thumbnail` - Proxy thumbnail images
- `GET /api/proxy-status` - Check proxy status

## Security Features

- Content Security Policy (CSP)
- X-Frame-Options: SAMEORIGIN
- X-Content-Type-Options: nosniff
- Referrer-Policy: strict-origin-when-cross-origin
- Permissions-Policy
- Rate limiting (30 requests/minute)
- X-Powered-By header removed

## SEO Features

- Meta tags (description, keywords, author)
- Open Graph tags for social sharing
- Twitter Cards
- Structured data (JSON-LD)
- Canonical URLs
- robots.txt
- sitemap.xml
- Semantic HTML5 markup

## Performance

- Response time: <100ms
- HTML size: ~20KB
- No render-blocking resources
- Image lazy loading
- Static asset caching
- Video format caching (1 hour TTL)
- Thumbnail caching (24 hours TTL)

## Browser Support

- Chrome (latest)
- Firefox (latest)
- Safari (latest)
- Edge (latest)
- Mobile browsers (iOS Safari, Chrome Mobile)

## Troubleshooting

### yt-dlp not found
- Install yt-dlp: `pip install yt-dlp` or download from [GitHub](https://github.com/yt-dlp/yt-dlp)
- Set `YT_DLP_PATH` in `.env` to the full path

### FFmpeg not found
- Install FFmpeg from [ffmpeg.org](https://ffmpeg.org/)
- Set `FFMPEG_PATH` in `.env` to the full path

### Downloads failing
- Check if yt-dlp and FFmpeg are properly installed
- Verify temp directory has write permissions
- Check server logs for errors

### CORS errors
- Ensure `cors` middleware is enabled in server.js
- Check that API_BASE_URL is correctly set in frontend

## License

MIT

## Author

VidSnap

## Support

For issues and feature requests, please open an issue on GitHub.