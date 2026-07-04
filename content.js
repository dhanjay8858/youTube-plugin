/**
 * YouTube AI Chat Extension - Content Script
 * 
 * This script runs in the context of youtube.com tabs. It listens for requests
 * from the popup to extract page metadata, such as the current video title.
 */

// Listener for messages from the popup or background service worker
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'getVideoMetadata') {
    // Attempt multiple selectors to extract YouTube video title accurately based on various layouts
    const titleSelectors = [
      'h1.ytd-watch-metadata yt-formatted-string',
      'ytd-watch-metadata h1 yt-formatted-string',
      'h1.title yt-formatted-string',
      '#container h1.title',
      'ytd-video-primary-info-renderer h1 yt-formatted-string'
    ];
    
    let title = null;
    for (const selector of titleSelectors) {
      const el = document.querySelector(selector);
      if (el && el.textContent.trim()) {
        title = el.textContent.trim();
        break;
      }
    }
    
    // Fallback: If elements not found, use document title clean of the YouTube suffix
    if (!title && document.title) {
      title = document.title.replace(/\s*-\s*YouTube$/, '').trim();
    }
    
    // Send back the scraped title
    sendResponse({ title: title || 'YouTube Video' });
  }
  
  // Return true to indicate we wish to send a response asynchronously
  return true;
});
