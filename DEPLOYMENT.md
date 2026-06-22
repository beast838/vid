# VidSnap Deployment Guide

Quick deployment guide for Render (backend) and Netlify (frontend).

## Prerequisites

- GitHub account
- Render account (https://render.com)
- Netlify account (https://netlify.com)
- Code pushed to GitHub repository

## Step 1: Deploy Backend to Render

### Option A: Using Render Blueprint (Recommended)

1. Go to [Render Dashboard](https://dashboard.render.com/)
2. Click "New" → "Blueprint"
3. Connect your GitHub repository
4. Render will automatically detect `render.yaml` and configure:
   - Docker environment
   - 10GB temp disk storage
   - Singapore region
   - Starter plan
5. Click "Apply" to deploy

### Option B: Manual Setup

1. Go to [Render Dashboard](https://dashboard.render.com/)
2. Click "New" → "Web Service"
3. Connect your GitHub repository
4. Configure:
   - **Name**: `vidsnap-backend`
   - **Environment**: `Docker`
   - **Region**: `Singapore` (or closest region)
   - **Plan**: `Starter`
   - **Health Check Path**: `/health`
5. Add Environment Variables:
   ```
   PORT=3001
   NODE_ENV=production
   YT_DLP_PATH=yt-dlp
   FFMPEG_PATH=ffmpeg
   USE_HSTS=false
   ```
6. Add Disk:
   - **Name**: `temp`
   - **Mount Path**: `/app/temp`
   - **Size**: `10 GB`
7. Click "Create Web Service"
8. Wait for deployment to complete
9. **Copy your Render URL**: `https://vidsnap-backend.onrender.com`

## Step 2: Deploy Frontend to Netlify

### Important: Update API URL First!

Before deploying, update the API base URL in `public/index.html`:

**Line 46** - Change from:
```javascript
const API_BASE = window.API_BASE_URL || '';
```

To:
```javascript
const API_BASE = window.API_BASE_URL || 'https://vidsnap-backend.onrender.com';
```

Replace `https://vidsnap-backend.onrender.com` with your actual Render URL.

### Deploy to Netlify

1. Go to [Netlify Dashboard](https://app.netlify.com/)
2. Click "New site from Git"
3. Connect your GitHub repository
4. Configure build settings:
   - **Branch to deploy**: `main` (or your branch)
   - **Build command**: `echo 'No build step required'`
   - **Publish directory**: `public`
5. Click "Deploy site"
6. Wait for deployment to complete
7. **Your site will be live at**: `https://your-site-name.netlify.app`

### Optional: Custom Domain

1. Go to Site settings → Domain management
2. Click "Add custom domain"
3. Follow instructions to configure DNS

## Step 3: Verify Deployment

### Test Backend (Render)

```bash
# Health check
curl https://vidsnap-backend.onrender.com/health

# Expected response:
# {"status":"ok","timestamp":"2026-06-22T..."}
```

### Test Frontend (Netlify)

1. Open your Netlify URL
2. Open browser DevTools (F12)
3. Check Console tab - should have no errors
4. Try fetching a video:
   - Paste a YouTube URL
   - Click "Fetch"
   - Should see video formats

## Environment Variables Reference

### Render (Backend)

| Variable | Value | Description |
|----------|-------|-------------|
| `PORT` | `3001` | Server port (Render sets this automatically) |
| `NODE_ENV` | `production` | Production environment |
| `YT_DLP_PATH` | `yt-dlp` | yt-dlp binary path |
| `FFMPEG_PATH` | `ffmpeg` | FFmpeg binary path |
| `USE_HSTS` | `false` | Disable HSTS (no HTTPS on Render free tier) |

### Netlify (Frontend)

| Variable | Value | Description |
|----------|-------|-------------|
| `API_BASE_URL` | `https://vidsnap-backend.onrender.com` | Backend API URL |

## Common Issues

### Issue: "Failed to fetch" error

**Solution**: 
- Check that Render backend is running
- Verify API_BASE_URL is correct in index.html
- Check CORS settings in server.js

### Issue: Downloads not working

**Solution**:
- Verify yt-dlp and FFmpeg are installed (check Render logs)
- Check temp directory permissions
- Ensure disk storage is mounted at `/app/temp`

### Issue: "Module not found" error

**Solution**:
- Run `npm install` locally
- Commit `package-lock.json` to Git
- Redeploy

### Issue: Site shows "Page not found" on Netlify

**Solution**:
- Ensure `netlify.toml` is in root directory
- Verify publish directory is set to `public`
- Check that `index.html` exists in `public/` folder

## Post-Deployment Checklist

- [ ] Backend health check returns 200 OK
- [ ] Frontend loads without console errors
- [ ] Can fetch video formats
- [ ] Can download videos
- [ ] Instagram posts load correctly
- [ ] Mobile responsive design works
- [ ] SSL certificate active (HTTPS)
- [ ] Custom domain configured (if applicable)

## Monitoring

### Render Logs
- Go to Render Dashboard → Your Service → Logs
- Monitor for errors and performance issues

### Netlify Analytics
- Go to Netlify Dashboard → Your Site → Analytics
- Monitor traffic and performance

## Scaling

### When to Upgrade Render Plan
- Starter plan: 512 MB RAM, 0.5 CPU (good for testing)
- Standard plan: 2 GB RAM, 1 CPU (recommended for production)
- Pro plan: 4 GB RAM, 2 CPU (for high traffic)

### When to Upgrade Netlify Plan
- Free tier: 100 GB bandwidth/month
- Pro plan: Unlimited bandwidth, better performance

## Cost Estimate

### Render (Backend)
- **Free tier**: Available with limitations (spins down after inactivity)
- **Starter**: $7/month (always on, 512 MB RAM)
- **Standard**: $25/month (2 GB RAM, recommended)

### Netlify (Frontend)
- **Free tier**: $0/month (100 GB bandwidth)
- **Pro**: $19/month (unlimited bandwidth)

**Total estimated cost**: $7-44/month depending on plan

## Support

For deployment issues:
1. Check Render/Netlify documentation
2. Review application logs
3. Open an issue on GitHub

## Quick Reference

| Service | URL Pattern | Purpose |
|---------|-------------|---------|
| Render Backend | `https://vidsnap-backend.onrender.com` | API server |
| Netlify Frontend | `https://vidsnap.netlify.app` | User interface |
| Health Check | `https://vidsnap-backend.onrender.com/health` | Backend status |

## Next Steps

1. Set up custom domain
2. Configure email for contact form
3. Add analytics (Google Analytics, Plausible, etc.)
4. Set up monitoring (UptimeRobot, etc.)
5. Configure CDN for better performance
6. Add error tracking (Sentry, etc.)

---

**Deployment complete!** 🚀

Your VidSnap video downloader is now live and ready to use.