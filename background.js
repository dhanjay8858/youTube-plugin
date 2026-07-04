/**
 * YouTube AI Chat Extension - Background Service Worker
 * 
 * Manages background tasks such as video indexing, chat processing, and status checks.
 * Keeps state persistent via chrome.storage.local, protecting against Service Worker
 * termination in Manifest V3.
 */

import { BACKEND_URL } from './utils.js';

// Cache in-memory for active operations
const activeOperations = {
  indexing: new Set(), // Set of videoIds currently being indexed
  chatting: new Set()  // Set of videoIds currently awaiting AI responses
};

// Safe wrapper to send message to popup
function sendMessageToPopup(message) {
  chrome.runtime.sendMessage(message).catch(() => {
    // Suppress errors when popup is closed
  });
}

// Check backend online status
async function checkBackendHealth() {
  try {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 3000); // 3-second timeout
    
    const response = await fetch(`${BACKEND_URL}/status`, {
      method: 'GET',
      signal: controller.signal
    });
    
    clearTimeout(id);
    return response.ok;
  } catch (error) {
    return false;
  }
}

// Update the stored indexing state of a video
async function updateVideoState(videoId, status, errorMsg = null) {
  const result = await chrome.storage.local.get('youtube_ai_chat_states');
  const states = result.youtube_ai_chat_states || {};
  
  states[videoId] = {
    status,
    error: errorMsg,
    updatedAt: Date.now()
  };
  
  await chrome.storage.local.set({ youtube_ai_chat_states: states });
  
  // Notify the popup of the state change
  sendMessageToPopup({
    action: 'videoStatusChanged',
    videoId,
    status,
    error: errorMsg
  });
}

// Start video indexing on backend
async function indexVideo(videoId) {
  // Prevent duplicate concurrent indexing calls
  if (activeOperations.indexing.has(videoId)) return;
  activeOperations.indexing.add(videoId);
  
  await updateVideoState(videoId, 'indexing');
  
  try {
    const isOnline = await checkBackendHealth();
    if (!isOnline) {
      throw new Error('Backend offline');
    }

    const controller = new AbortController();
    // Indexing might take longer, set a generous timeout (e.g. 60s)
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    const response = await fetch(`${BACKEND_URL}/load-video`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ video_id: videoId }),
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(errText || `Server responded with status ${response.status}`);
    }

    const data = await response.json();
    if (data.status === 'success') {
      await updateVideoState(videoId, 'indexed');
    } else {
      throw new Error(data.message || 'Indexing failed');
    }
  } catch (error) {
    let friendlyMessage = error.message;
    if (error.name === 'AbortError') {
      friendlyMessage = 'Loading timed out (backend is taking too long)';
    } else if (error.message === 'Backend offline' || error.message.includes('Failed to fetch')) {
      friendlyMessage = 'Backend server offline (connection refused)';
    } else if (error.message.includes('transcript') || error.message.includes('caption')) {
      friendlyMessage = 'Captions or transcript unavailable for this video';
    } else if (error.message.includes('Gemini')) {
      friendlyMessage = 'Gemini API processing failed';
    }
    
    await updateVideoState(videoId, 'error', friendlyMessage);
  } finally {
    activeOperations.indexing.delete(videoId);
  }
}

// Send user question to backend chat
async function askQuestion(videoId, question) {
  if (activeOperations.chatting.has(videoId)) return;
  activeOperations.chatting.add(videoId);
  
  // Inform popup that generating has started
  sendMessageToPopup({
    action: 'chatGeneratingStarted',
    videoId
  });

  try {
    const isOnline = await checkBackendHealth();
    if (!isOnline) {
      throw new Error('Backend offline');
    }

    const controller = new AbortController();
    // Give 30s timeout for LLM generation
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    const response = await fetch(`${BACKEND_URL}/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ question: question }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`Server returned error ${response.status}`);
    }

    const data = await response.json();
    const answer = data.answer || 'No answer returned.';

    // Save history
    const historyKey = `youtube_ai_chat_history_${videoId}`;
    const historyResult = await chrome.storage.local.get(historyKey);
    const history = historyResult[historyKey] || [];
    
    const aiMessage = {
      sender: 'ai',
      text: answer,
      timestamp: Date.now()
    };
    
    history.push(aiMessage);
    await chrome.storage.local.set({ [historyKey]: history });

    sendMessageToPopup({
      action: 'chatGeneratingFinished',
      videoId,
      message: aiMessage
    });
  } catch (error) {
    let friendlyMessage = error.message;
    if (error.name === 'AbortError') {
      friendlyMessage = 'Request timed out (AI took too long to respond)';
    } else if (error.message === 'Backend offline') {
      friendlyMessage = 'Backend server offline (connection refused)';
    }
    
    sendMessageToPopup({
      action: 'chatGeneratingFailed',
      videoId,
      error: friendlyMessage
    });
  } finally {
    activeOperations.chatting.delete(videoId);
  }
}

// Handle message requests from Popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'indexVideo') {
    indexVideo(request.videoId);
    sendResponse({ status: 'started' });
  } 
  else if (request.action === 'askQuestion') {
    askQuestion(request.videoId, request.question);
    sendResponse({ status: 'started' });
  } 
  else if (request.action === 'checkHealth') {
    checkBackendHealth().then(isOnline => {
      sendResponse({ isOnline });
    });
    return true; // async response
  }
  else if (request.action === 'clearBackendChat') {
    // Send clear-chat POST request
    fetch(`${BACKEND_URL}/clear-chat`, { method: 'POST' })
      .then(res => res.json())
      .then(data => sendResponse({ success: true, data }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // async response
  }
  else if (request.action === 'getActiveOperations') {
    sendResponse({
      isIndexing: activeOperations.indexing.has(request.videoId),
      isChatting: activeOperations.chatting.has(request.videoId)
    });
  }
  
  return true;
});
