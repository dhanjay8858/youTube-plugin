/**
 * YouTube AI Chat Extension - Utility Functions
 * This file contains helpers for parsing URLs, escaping inputs,
 * and rendering markdown and code blocks in a secure, performant manner.
 */

// API Base URL
export const BACKEND_URL = 'http://localhost:8000';

/**
 * Extracts the 11-character YouTube Video ID from any valid YouTube URL.
 * Supports standard watch URLs, short URLs (youtu.be), embedded URLs, and share URLs.
 * @param {string} url - The URL to inspect
 * @returns {string|null} The extracted Video ID or null if not found
 */
export function getYouTubeVideoId(url) {
  if (!url) return null;
  try {
    const parsedUrl = new URL(url);
    // Handle youtu.be domain
    if (parsedUrl.hostname === 'youtu.be') {
      return parsedUrl.pathname.slice(1);
    }
    // Handle youtube.com/embed
    if (parsedUrl.pathname.startsWith('/embed/')) {
      return parsedUrl.pathname.split('/')[2];
    }
    // Handle standard watch page
    if (parsedUrl.pathname === '/watch') {
      return parsedUrl.searchParams.get('v');
    }
    // Fallback regex for other formats (like shorts, etc)
    const regExp = /^.*(?:shorts\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]{11})/;
    const match = url.match(regExp);
    return (match && match[1]) ? match[1] : null;
  } catch (e) {
    // URL parsing failed, try backup regex matching on raw string
    const regExp = /^.*(?:youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]{11})/;
    const match = url.match(regExp);
    return (match && match[1]) ? match[1] : null;
  }
}

/**
 * Escapes special characters to prevent cross-site scripting (XSS).
 * @param {string} str - Unsafe string
 * @returns {string} Safe HTML-escaped string
 */
export function escapeHTML(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Decodes a base64 string to a UTF-8 string safely.
 * @param {string} str - Base64 encoded string
 * @returns {string} Decoded string
 */
export function decodeBase64Safe(str) {
  try {
    return decodeURIComponent(escape(atob(str)));
  } catch (e) {
    return atob(str);
  }
}

/**
 * Helper to parse inline markdown formatting (bold, italics, inline code).
 * @param {string} content - HTML-escaped line content
 * @returns {string} Rich HTML formatted string
 */
function parseInlineStyles(content) {
  // Bold: **text**
  content = content.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
  
  // Italics: *text*
  content = content.replace(/\*([\s\S]+?)\*/g, '<em>$1</em>');
  
  // Inline Code: `code`
  content = content.replace(/`([^`]+)`/g, '<code>$1</code>');
  
  return content;
}

/**
 * Custom safe Markdown and Code Block parser for Manifest V3.
 * Converted to pure ES6 to comply with security guidelines.
 * @param {string} text - Raw markdown text
 * @returns {string} Rich HTML structure
 */
export function parseMarkdown(text) {
  if (!text) return '';

  const codeBlocks = [];
  let processedText = text;
  
  // 1. Extract code blocks to avoid formatting inside them
  const codeBlockRegex = /```(\w*)\n([\s\S]*?)\n?```/g;
  processedText = processedText.replace(codeBlockRegex, (match, lang, code) => {
    const placeholder = `__CODE_BLOCK_PLACEHOLDER_${codeBlocks.length}__`;
    codeBlocks.push({
      lang: lang || 'text',
      code: code
    });
    return placeholder;
  });

  // 2. Escape HTML on non-code content to prevent XSS
  processedText = escapeHTML(processedText);

  // 3. Process remaining elements line-by-line
  const lines = processedText.split('\n');
  let inList = false;
  let listType = null; // 'ul' or 'ol'
  let htmlOutput = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    
    // Unordered Lists (- item or * item)
    const ulMatch = line.match(/^(\s*)(?:-|\*)\s+(.+)$/);
    if (ulMatch) {
      if (!inList || listType !== 'ul') {
        if (inList) htmlOutput.push(`</${listType}>`);
        htmlOutput.push('<ul>');
        inList = true;
        listType = 'ul';
      }
      let content = ulMatch[2];
      content = parseInlineStyles(content);
      htmlOutput.push(`<li>${content}</li>`);
      continue;
    }

    // Ordered Lists (1. item)
    const olMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);
    if (olMatch) {
      if (!inList || listType !== 'ol') {
        if (inList) htmlOutput.push(`</${listType}>`);
        htmlOutput.push('<ol>');
        inList = true;
        listType = 'ol';
      }
      let content = olMatch[2];
      content = parseInlineStyles(content);
      htmlOutput.push(`<li>${content}</li>`);
      continue;
    }

    // Close lists if we hit a non-list line
    if (inList && !ulMatch && !olMatch) {
      htmlOutput.push(`</${listType}>`);
      inList = false;
      listType = null;
    }

    // Headings (H1 to H6)
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      let content = headingMatch[2];
      content = parseInlineStyles(content);
      htmlOutput.push(`<h${level}>${content}</h${level}>`);
      continue;
    }

    // Skip empty lines (convert to space or let paragraphs break it)
    if (line.trim() === '') {
      continue;
    }

    // Check if the line is just our code block placeholder
    if (line.startsWith('__CODE_BLOCK_PLACEHOLDER_') && line.endsWith('__')) {
      htmlOutput.push(line);
      continue;
    }

    // Normal Text Line -> Wrap in Paragraph
    let content = parseInlineStyles(line);
    htmlOutput.push(`<p>${content}</p>`);
  }

  // Close lists at EOF
  if (inList) {
    htmlOutput.push(`</${listType}>`);
  }

  let finalHtml = htmlOutput.join('\n');

  // 4. Restore code blocks with beautiful wrappers and action buttons
  codeBlocks.forEach((block, index) => {
    const placeholder = `__CODE_BLOCK_PLACEHOLDER_${index}__`;
    const escapedCode = escapeHTML(block.code);
    
    // Safely encode code contents in base64 to avoid HTML breaking in button attributes
    let base64Code;
    try {
      base64Code = btoa(unescape(encodeURIComponent(block.code)));
    } catch (e) {
      base64Code = btoa(block.code); // Fallback
    }

    const codeBlockHtml = `
      <div class="code-block-container">
        <div class="code-block-header">
          <span class="code-block-lang">${block.lang.toUpperCase() || 'CODE'}</span>
          <button class="copy-code-btn" data-code="${base64Code}">
            <svg class="copy-icon" viewBox="0 0 24 24" width="14" height="14">
              <path fill="currentColor" d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/>
            </svg>
            <span>Copy</span>
          </button>
        </div>
        <pre class="code-block-body"><code>${escapedCode}</code></pre>
      </div>
    `;

    // Replace placeholders. If wrapped in paragraph tags, remove the paragraph wrapper for layout consistency.
    const paragraphPlaceholderRegex = new RegExp(`<p>\\s*${placeholder}\\s*</p>`, 'g');
    if (paragraphPlaceholderRegex.test(finalHtml)) {
      finalHtml = finalHtml.replace(paragraphPlaceholderRegex, codeBlockHtml);
    } else {
      finalHtml = finalHtml.replace(placeholder, codeBlockHtml);
    }
  });

  return finalHtml;
}
