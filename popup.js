/**
 * YouTube AI Chat Extension - Popup script
 * 
 * Orchestrates the user interface, listens for user inputs, handles video switches,
 * manages chat rendering, and coordinates with background.js for background processing.
 */

import { getYouTubeVideoId, parseMarkdown, decodeBase64Safe } from './utils.js';

// DOM elements
const elVideoCard = document.getElementById('video-card');
const elVideoThumbnail = document.getElementById('video-thumbnail');
const elVideoTitle = document.getElementById('video-title');
const elStatusIndicator = document.getElementById('status-indicator');

const elWelcomeView = document.getElementById('welcome-view');
const elNonYoutubeView = document.getElementById('non-youtube-view');
const elLoadingView = document.getElementById('loading-view');
const elChatView = document.getElementById('chat-view');

const elIndexNowBtn = document.getElementById('index-now-btn');
const elClearChatBtn = document.getElementById('clear-chat-btn');
const elChatMessages = document.getElementById('chat-messages');
const elChatTextarea = document.getElementById('chat-textarea');
const elSendBtn = document.getElementById('send-btn');
const elTypingIndicator = document.getElementById('typing-indicator');

const elNewVideoOverlay = document.getElementById('new-video-overlay');
const elOverlayCancelBtn = document.getElementById('overlay-cancel-btn');
const elOverlayIndexBtn = document.getElementById('overlay-index-btn');

const elErrorBanner = document.getElementById('error-banner');
const elErrorBannerText = document.getElementById('error-banner-text');
const elCloseErrorBtn = document.getElementById('close-error-btn');

let activeVideoId = null;
let activeVideoTitle = 'YouTube Video';

// Initialize the extension popup
document.addEventListener('DOMContentLoaded', async () => {
  setupEventListeners();
  await initUI();
});

// Configure event listeners
function setupEventListeners() {
  // Index buttons
  elIndexNowBtn.addEventListener('click', () => triggerVideoIndexing());
  elOverlayIndexBtn.addEventListener('click', () => {
    hideNewVideoOverlay();
    triggerVideoIndexing();
  });
  elOverlayCancelBtn.addEventListener('click', () => {
    hideNewVideoOverlay();
    switchView('welcome-view');
  });

  // Chat message sending
  elSendBtn.addEventListener('click', () => submitQuestion());
  elChatTextarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitQuestion();
    }
  });

  // Autosize textarea
  elChatTextarea.addEventListener('input', () => {
    elChatTextarea.style.height = 'auto';
    const newHeight = Math.min(80, elChatTextarea.scrollHeight - 2);
    elChatTextarea.style.height = `${newHeight}px`;
    elSendBtn.disabled = elChatTextarea.value.trim() === '';
  });

  // Clear chat
  elClearChatBtn.addEventListener('click', () => clearHistory());

  // Event delegation for Copy & Retry buttons in chat messages
  elChatMessages.addEventListener('click', async (e) => {
    const target = e.target.closest('button');
    if (!target) return;

    if (target.classList.contains('copy-code-btn')) {
      // Copy code block content
      const base64Code = target.getAttribute('data-code');
      const code = decodeBase64Safe(base64Code);
      await copyToClipboard(code, target);
    } 
    else if (target.classList.contains('msg-action-btn') && target.dataset.action === 'copy') {
      // Copy whole AI message content
      const base64Text = target.getAttribute('data-text');
      const text = decodeBase64Safe(base64Text);
      await copyToClipboard(text, target);
    } 
    else if (target.classList.contains('msg-action-btn') && target.dataset.action === 'retry') {
      // Retry question
      retryLastQuestion();
    }
  });

  // Close error banner
  elCloseErrorBtn.addEventListener('click', () => hideErrorBanner());
}

// Initialize popup view state depending on current URL
async function initUI() {
  try {
    // 1. Check if user is on an active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab || !tab.url) {
      showNonYoutubeView();
      return;
    }

    // 2. Extract Video ID
    const videoId = getYouTubeVideoId(tab.url);
    if (!videoId) {
      showNonYoutubeView();
      return;
    }
    
    activeVideoId = videoId;
    
    // Set thumbnail
    elVideoThumbnail.src = `https://img.youtube.com/vi/${activeVideoId}/mqdefault.jpg`;
    elVideoThumbnail.onerror = () => {
      elVideoThumbnail.src = 'icons/icon128.png'; // Fallback
    };
    elVideoCard.classList.remove('hidden');

    // 3. Fetch video title from content script
    chrome.tabs.sendMessage(tab.id, { action: 'getVideoMetadata' }, (response) => {
      if (response && response.title) {
        activeVideoTitle = response.title;
        elVideoTitle.textContent = response.title;
      } else {
        elVideoTitle.textContent = 'YouTube Video';
      }
    });

    // 4. Check background operation state
    chrome.runtime.sendMessage({ action: 'getActiveOperations', videoId: activeVideoId }, async (operations) => {
      const isIndexing = operations?.isIndexing || false;
      const isChatting = operations?.isChatting || false;

      // Load stored index state
      const storage = await chrome.storage.local.get(['youtube_ai_chat_states', 'last_active_video_id']);
      const states = storage.youtube_ai_chat_states || {};
      const videoState = states[activeVideoId];
      const lastActiveVideoId = storage.last_active_video_id;

      // Handle video change detection
      let isNewVideo = false;
      if (lastActiveVideoId && lastActiveVideoId !== activeVideoId) {
        // Active video has changed. If the new video is NOT indexed yet, trigger prompt
        if (!videoState || (videoState.status !== 'indexed' && videoState.status !== 'indexing')) {
          isNewVideo = true;
        }
      }
      
      // Update last active video in storage
      await chrome.storage.local.set({ last_active_video_id: activeVideoId });

      if (isIndexing) {
        updateStatusBadge('indexing');
        switchView('loading-view');
      } 
      else if (isChatting) {
        updateStatusBadge('indexed');
        switchView('chat-view');
        await renderChatHistory();
        showTypingIndicator();
      } 
      else if (videoState) {
        updateStatusBadge(videoState.status, videoState.error);
        if (videoState.status === 'indexed') {
          switchView('chat-view');
          await renderChatHistory();
        } else if (videoState.status === 'indexing') {
          switchView('loading-view');
        } else {
          // 'error' or 'idle'
          switchView('welcome-view');
          if (isNewVideo) showNewVideoOverlay();
        }
      } 
      else {
        updateStatusBadge('idle');
        switchView('welcome-view');
        if (isNewVideo) showNewVideoOverlay();
      }
    });

  } catch (error) {
    console.error('Error during initUI:', error);
    showNonYoutubeView();
  }
}

// Listen for messages from background service worker
chrome.runtime.onMessage.addListener(async (message) => {
  if (message.videoId !== activeVideoId) return;

  switch (message.action) {
    case 'videoStatusChanged':
      updateStatusBadge(message.status, message.error);
      if (message.status === 'indexed') {
        switchView('chat-view');
        await renderChatHistory();
      } else if (message.status === 'indexing') {
        switchView('loading-view');
      } else if (message.status === 'error') {
        switchView('welcome-view');
        displayToastError(message.error || 'Indexing failed');
      }
      break;

    case 'chatGeneratingStarted':
      showTypingIndicator();
      break;

    case 'chatGeneratingFinished':
      hideTypingIndicator();
      await renderChatHistory();
      enableChatInput(true);
      break;

    case 'chatGeneratingFailed':
      hideTypingIndicator();
      displayToastError(message.error || 'Failed to generate response');
      enableChatInput(true);
      break;
  }
});

// Switch visible panel views
function switchView(viewId) {
  hideErrorBanner(); // Hide old error messages when view changes
  
  const views = [elWelcomeView, elNonYoutubeView, elLoadingView, elChatView];
  views.forEach(view => {
    if (view.id === viewId) {
      view.classList.remove('hidden');
    } else {
      view.classList.add('hidden');
    }
  });

  // Enable/disable clear history button in header based on view
  if (viewId === 'chat-view') {
    elClearChatBtn.classList.remove('hidden');
  } else {
    elClearChatBtn.classList.add('hidden');
  }
}

// Display errors as a temporary system bubble in chat or banner
function displayToastError(errorMsg) {
  const isChatVisible = !elChatView.classList.contains('hidden');
  if (isChatVisible) {
    const errorBubble = document.createElement('div');
    errorBubble.className = 'chat-message ai';
    errorBubble.innerHTML = `
      <div class="ai-avatar" style="background: var(--status-error)">!</div>
      <div class="bubble" style="border-color: var(--status-error); color: #f87171;">
        <p><strong>Error:</strong> ${errorMsg}</p>
      </div>
    `;
    elChatMessages.appendChild(errorBubble);
    scrollToBottom();
  } else {
    showErrorBanner(errorMsg);
  }
}

// Inline error banner controller
function showErrorBanner(message) {
  elErrorBannerText.textContent = message;
  elErrorBanner.classList.remove('hidden');
}

function hideErrorBanner() {
  elErrorBanner.classList.add('hidden');
}

// Show/hide overlay prompt for new video detection
function showNewVideoOverlay() {
  elNewVideoOverlay.classList.remove('hidden');
}

function hideNewVideoOverlay() {
  elNewVideoOverlay.classList.add('hidden');
}

function showNonYoutubeView() {
  elVideoCard.classList.add('hidden');
  switchView('non-youtube-view');
}

// Update the status indicator badge
function updateStatusBadge(status, errorMsg = null) {
  elStatusIndicator.className = `status-badge ${status}`;
  
  switch (status) {
    case 'idle':
      elStatusIndicator.textContent = 'Not Indexed';
      break;
    case 'indexing':
      elStatusIndicator.textContent = 'Indexing...';
      break;
    case 'indexed':
      elStatusIndicator.textContent = 'Indexed';
      break;
    case 'error':
      elStatusIndicator.textContent = 'Error';
      if (errorMsg) {
        elStatusIndicator.title = errorMsg;
      }
      break;
    default:
      elStatusIndicator.textContent = status;
  }
}

// Trigger video loading on backend
function triggerVideoIndexing() {
  if (!activeVideoId) return;
  chrome.runtime.sendMessage({ action: 'indexVideo', videoId: activeVideoId });
}

// Send user question
async function submitQuestion() {
  const question = elChatTextarea.value.trim();
  if (!question || !activeVideoId) return;

  // 1. Disable inputs
  enableChatInput(false);
  elChatTextarea.value = '';
  elChatTextarea.style.height = 'auto';

  // 2. Append User question to history
  const historyKey = `youtube_ai_chat_history_${activeVideoId}`;
  const storage = await chrome.storage.local.get(historyKey);
  const history = storage[historyKey] || [];
  
  const userMsg = {
    sender: 'user',
    text: question,
    timestamp: Date.now()
  };
  
  history.push(userMsg);
  await chrome.storage.local.set({ [historyKey]: history });

  // 3. Render immediate UI updates
  await renderChatHistory();
  showTypingIndicator();

  // 4. Send to background.js
  chrome.runtime.sendMessage({ action: 'askQuestion', videoId: activeVideoId, question });
}

// Render active video's chat message list
async function renderChatHistory() {
  if (!activeVideoId) return;
  
  const historyKey = `youtube_ai_chat_history_${activeVideoId}`;
  const storage = await chrome.storage.local.get(historyKey);
  const history = storage[historyKey] || [];

  elChatMessages.innerHTML = '';

  history.forEach((msg, idx) => {
    const isUser = msg.sender === 'user';
    const messageContainer = document.createElement('div');
    messageContainer.className = `chat-message ${isUser ? 'user' : 'ai'}`;

    const avatarHtml = isUser 
      ? '<div class="user-avatar">U</div>' 
      : '<div class="ai-avatar">AI</div>';

    let contentHtml = '';
    if (isUser) {
      // Escape user input text and render simple paragraphs
      const escaped = msg.text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      contentHtml = `<p>${escaped.replace(/\n/g, '<br>')}</p>`;
    } else {
      // Parse markdown response safely
      contentHtml = parseMarkdown(msg.text);
    }

    let actionsHtml = '';
    // Append copy/retry action buttons to AI replies
    if (!isUser) {
      let base64Text;
      try {
        base64Text = btoa(unescape(encodeURIComponent(msg.text)));
      } catch (e) {
        base64Text = btoa(msg.text);
      }

      const isLastMessage = idx === history.length - 1;
      const retryBtnHtml = isLastMessage
        ? `<button class="msg-action-btn" data-action="retry" title="Regenerate Answer">
            <svg viewBox="0 0 24 24" width="12" height="12">
              <path fill="currentColor" d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/>
            </svg>
            <span>Retry</span>
           </button>`
        : '';

      actionsHtml = `
        <div class="message-actions">
          <button class="msg-action-btn" data-action="copy" data-text="${base64Text}" title="Copy Response">
            <svg viewBox="0 0 24 24" width="12" height="12">
              <path fill="currentColor" d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/>
            </svg>
            <span>Copy</span>
          </button>
          ${retryBtnHtml}
        </div>
      `;
    }

    messageContainer.innerHTML = `
      ${avatarHtml}
      <div class="bubble-wrapper" style="display: flex; flex-direction: column; max-width: calc(100% - 38px);">
        <div class="bubble">${contentHtml}</div>
        ${actionsHtml}
      </div>
    `;

    elChatMessages.appendChild(messageContainer);
  });

  scrollToBottom();
}

// Clear chat history for the active video
async function clearHistory() {
  if (!activeVideoId) return;

  const confirmation = confirm('Are you sure you want to clear the chat history for this video?');
  if (!confirmation) return;

  const historyKey = `youtube_ai_chat_history_${activeVideoId}`;
  
  // Clear local storage history
  await chrome.storage.local.remove(historyKey);
  
  // Clear UI messages
  elChatMessages.innerHTML = '';
  
  // Reset input area
  elChatTextarea.value = '';
  elChatTextarea.style.height = 'auto';
  elSendBtn.disabled = true;

  // Inform backend to wipe chat sessions
  chrome.runtime.sendMessage({ action: 'clearBackendChat' });
}

// Retry/regenerate response for last question
async function retryLastQuestion() {
  if (!activeVideoId) return;

  const historyKey = `youtube_ai_chat_history_${activeVideoId}`;
  const storage = await chrome.storage.local.get(historyKey);
  const history = storage[historyKey] || [];

  if (history.length < 2) return; // Must have at least a user question and a response

  // Find last user question
  let lastUserQuestionIndex = -1;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].sender === 'user') {
      lastUserQuestionIndex = i;
      break;
    }
  }

  if (lastUserQuestionIndex === -1) return;

  const lastQuestion = history[lastUserQuestionIndex].text;

  // Trim history down to just before the last AI answer
  // (Removing the old AI response and any trailing errors)
  const updatedHistory = history.slice(0, lastUserQuestionIndex + 1);
  await chrome.storage.local.set({ [historyKey]: updatedHistory });

  // Re-render UI & disable input
  await renderChatHistory();
  showTypingIndicator();
  enableChatInput(false);

  // Send request again
  chrome.runtime.sendMessage({ action: 'askQuestion', videoId: activeVideoId, question: lastQuestion });
}

// Utility functions
function showTypingIndicator() {
  elTypingIndicator.classList.remove('hidden');
  scrollToBottom();
}

function hideTypingIndicator() {
  elTypingIndicator.classList.add('hidden');
}

function enableChatInput(enabled) {
  elChatTextarea.disabled = !enabled;
  elSendBtn.disabled = !enabled || elChatTextarea.value.trim() === '';
  if (enabled) {
    elChatTextarea.focus();
  }
}

function scrollToBottom() {
  elChatMessages.scrollTop = elChatMessages.scrollHeight;
}

// Copies text to clipboard and toggles status feedback on button
async function copyToClipboard(text, buttonElement) {
  try {
    await navigator.clipboard.writeText(text);
    
    // UI feedback
    const labelSpan = buttonElement.querySelector('span');
    const originalText = labelSpan.textContent;
    
    labelSpan.textContent = 'Copied!';
    buttonElement.style.color = 'var(--status-indexed)';
    
    setTimeout(() => {
      labelSpan.textContent = originalText;
      buttonElement.style.color = '';
    }, 1500);
  } catch (err) {
    console.error('Clipboard copy failed:', err);
  }
}
