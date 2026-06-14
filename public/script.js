// DOM Elements
const messagesContainer = document.getElementById('messagesContainer');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const clearChatBtn = document.getElementById('clearChatBtn');
const newChatBtn = document.getElementById('newChatBtn');

// Conversation ID
let currentConversationId = 'default';

// Enhanced addMessage – supports text and images
function addMessage(content, isUser, isImage = false) {
    const messageDiv = document.createElement('div');
    messageDiv.className = 'message-row';
    
    const avatar = document.createElement('div');
    avatar.className = `avatar ${isUser ? 'user-avatar' : 'ai-avatar'}`;
    avatar.innerHTML = isUser ? '<i class="fas fa-user"></i>' : (isImage ? '<i class="fas fa-image"></i>' : '<i class="fas fa-brain"></i>');
    
    const bubble = document.createElement('div');
    bubble.className = `message-bubble ${isUser ? 'user-bubble' : 'ai-bubble'}`;
    
    if (isImage) {
        bubble.innerHTML = content;
    } else {
        bubble.textContent = content;
    }
    
    messageDiv.appendChild(avatar);
    messageDiv.appendChild(bubble);
    messagesContainer.appendChild(messageDiv);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

// Show typing indicator
let typingIndicator = null;
function showTyping() {
    if (typingIndicator) return;
    typingIndicator = document.createElement('div');
    typingIndicator.className = 'message-row';
    typingIndicator.innerHTML = `
        <div class="avatar ai-avatar"><i class="fas fa-brain"></i></div>
        <div class="message-bubble ai-bubble">Typing<span class="dot-flashing"></span></div>
    `;
    messagesContainer.appendChild(typingIndicator);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function hideTyping() {
    if (typingIndicator) {
        typingIndicator.remove();
        typingIndicator = null;
    }
}

// Send message to backend with 30s timeout
async function sendMessage(message) {
    if (!message.trim()) return;
    
    userInput.disabled = true;
    sendBtn.disabled = true;
    
    addMessage(message, true);
    userInput.value = '';
    userInput.style.height = 'auto';
    
    showTyping();
    
    // Create abort controller for timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000); // 30 seconds
    
    try {
        const response = await fetch('/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: message,
                conversationId: currentConversationId
            }),
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        
        const data = await response.json();
        hideTyping();
        
        if (response.ok) {
            addMessage(data.reply, false);
        } else {
            addMessage(`Error: ${data.error || 'Something went wrong'}`, false);
        }
    } catch (error) {
        clearTimeout(timeoutId);
        hideTyping();
        if (error.name === 'AbortError') {
            addMessage("Request timed out. The AI is taking too long – please try again.", false);
        } else {
            addMessage(`Network error: ${error.message}. Is the server running?`, false);
        }
    } finally {
        userInput.disabled = false;
        sendBtn.disabled = false;
        userInput.focus();
    }
}

// Generate image from text prompt (also with timeout)
async function generateImage(prompt) {
    if (!prompt.trim()) return;
    
    addMessage(`🎨 Generate image: ${prompt}`, true);
    showTyping();
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000); // 60 seconds for images
    
    try {
        const response = await fetch('/generate-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: prompt }),
            signal: controller.signal
        });
        clearTimeout(timeoutId);
        
        const data = await response.json();
        hideTyping();
        
        if (response.ok && data.image) {
            const imgHtml = `<img src="${data.image}" alt="AI generated image" style="max-width: 100%; border-radius: 8px; margin-top: 5px;">`;
            addMessage(imgHtml, false, true);
        } else {
            addMessage(`❌ Image failed: ${data.error || 'Unknown error'}`, false);
        }
    } catch (error) {
        clearTimeout(timeoutId);
        hideTyping();
        if (error.name === 'AbortError') {
            addMessage("Image generation timed out – the model is slow, try again.", false);
        } else {
            addMessage(`Network error: ${error.message}`, false);
        }
    }
}

// Clear current conversation
async function clearConversation() {
    try {
        await fetch('/clear', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ conversationId: currentConversationId })
        });
        const messages = messagesContainer.querySelectorAll('.message-row');
        messages.forEach(msg => msg.remove());
        const welcomeDiv = document.createElement('div');
        welcomeDiv.className = 'welcome-message';
        welcomeDiv.innerHTML = `
            <div class="avatar ai-avatar"><i class="fas fa-brain"></i></div>
            <div class="message-bubble ai-bubble">
                Conversation cleared. Ask me anything!
            </div>
        `;
        messagesContainer.appendChild(welcomeDiv);
    } catch (error) {
        console.error('Clear failed:', error);
    }
}

// New chat
function newChat() {
    currentConversationId = 'conv_' + Date.now() + '_' + Math.random().toString(36).substr(2, 8);
    clearConversation();
    addMessage("New chat started. Hi there!", false);
}

// Event listeners
sendBtn.addEventListener('click', () => {
    const msg = userInput.value.trim();
    if (msg) sendMessage(msg);
});

userInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const msg = userInput.value.trim();
        if (msg) sendMessage(msg);
    }
});

clearChatBtn.addEventListener('click', clearConversation);
newChatBtn.addEventListener('click', newChat);

// Image button event
const imageBtn = document.getElementById('imageBtn');
if (imageBtn) {
    imageBtn.addEventListener('click', () => {
        const prompt = userInput.value.trim();
        if (prompt) {
            generateImage(prompt);
            userInput.value = '';
            userInput.style.height = 'auto';
        } else {
            addMessage("Please type an image description first.", false);
        }
    });
}

// Auto-resize textarea
userInput.addEventListener('input', function() {
    this.style.height = 'auto';
    this.style.height = Math.min(this.scrollHeight, 200) + 'px';
});

// Initial focus
userInput.focus();