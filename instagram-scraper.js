const { ultraigdl } = require('ultra-igdl');

// Initialize extractor once
const extractor = new ultraigdl();

async function scrapeInstagramPost(url) {
  if (!url.includes('instagram.com/p/') && !url.includes('instagram.com/reel/') && !url.includes('instagram.com/tv/')) {
    throw new Error('Not a valid Instagram post URL');
  }

  try {
    console.log(`[instagram] Fetching: ${url}`);
    
    // Use ultra-igdl for fast, reliable extraction
    const result = await extractor.info(url);
    
    if (!result || !result.media || result.media.length === 0) {
      throw new Error('No media found in this Instagram post');
    }

    const images = result.media
      .filter(item => item.type === 'image')
      .map((item, index) => ({
        id: `${index + 1}`,
        url: item.url,
        thumbnail: item.url,
        width: item.width || 0,
        height: item.height || 0,
        title: ''
      }));

    if (images.length === 0) {
      throw new Error('No images found in this Instagram post');
    }

    const displayTitle = result.caption || 'Instagram Post';
    const uploader = result.username || 'Instagram';
    const uploaderUrl = uploader !== 'Instagram' ? `https://www.instagram.com/${uploader}/` : '';

    console.log(`[instagram] ✓ ${images.length} image(s) | uploader: ${uploader}`);

    return {
      title: displayTitle,
      thumbnail: images[0].thumbnail,
      uploader,
      uploaderUrl,
      description: result.caption || '',
      images,
      imageCount: images.length
    };
  } catch (error) {
    console.error('[instagram] Error:', error.message);
    throw new Error(`Failed to fetch Instagram post: ${error.message}`);
  }
}

// Clear cache if supported
function clearCache() {
  try {
    extractor.clearCache();
  } catch (_) {}
}

module.exports = { scrapeInstagramPost, clearCache };