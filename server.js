// Import required modules
const express = require('express');
const axios = require('axios');
const path = require('path');
require('dotenv').config();

// Initialize Express app
const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Hugging Face API endpoint for DialoGPT-medium
const HF_API_URL = 'https://api-inference.huggingface.co/models/microsoft/DialoGPT-medium';
// You can get a free token from huggingface.co/settings/tokens
// If no token is provided, we still try but may hit rate limits
const HF_API_TOKEN = process.env.HF_API_TOKEN || '';

// In-memory conversation history store (for demo, resets on restart)
// In production, use a database or session store
const conversations = new Map();

// Helper: call Hugging Face API with retry logic
async function callHuggingFace(prompt, conversationId) {
    try {
        // Prepare payload - DialoGPT expects "inputs" and optional "parameters"
        const payload = {
            inputs: {
                text: prompt,
                // We can pass conversation history in a specific format, but simple text works
            },
            parameters: {
                max_length: 150,
                temperature: 0.7,
                top_p: 0.9,
                do_sample: true
            }
        };

        // For DialoGPT, sometimes we need to send the whole conversation history as a string
        // Let's fetch previous conversation turns if any
        let history = conversations.get(conversationId) || [];
        let fullPrompt = prompt;
        if (history.length > 0) {
            // Build context: previous Q&A pairs
            const context = history.map(turn => `User: ${turn.user}\nAI: ${turn.assistant}`).join('\n');
            fullPrompt = context + '\nUser: ' + prompt + '\nAI:';
        } else {
            fullPrompt = 'User: ' + prompt + '\nAI:';
        }

        const response = await axios.post(
            HF_API_URL,
            {
                inputs: fullPrompt,
                parameters: {
                    max_new_tokens: 100,
                    temperature: 0.7,
                    top_p: 0.9,
                    repetition_penalty: 1.2,
                    do_sample: true
                }
            },
            {
                headers: {
                    'Authorization': `Bearer ${HF_API_TOKEN}`,
                    'Content-Type': 'application/json'
                },
                timeout: 30000
            }
        );

        // Response format: [ { generated_text: "..." } ] or similar
        let generated = '';
        if (response.data && Array.isArray(response.data) && response.data[0] && response.data[0].generated_text) {
            generated = response.data[0].generated_text;
            // Remove the prompt part to get only AI reply
            if (generated.includes('AI:')) {
                const parts = generated.split('AI:');
                generated = parts[parts.length - 1].trim();
            } else {
                generated = generated.replace(fullPrompt, '').trim();
            }
        } else if (response.data && response.data.generated_text) {
            generated = response.data.generated_text;
            if (generated.includes('AI:')) {
                const parts = generated.split('AI:');
                generated = parts[parts.length - 1].trim();
            }
        } else {
            generated = "I'm not sure how to respond to that. Try asking differently?";
        }

        // Clean up response
        generated = generated.replace(/User:.*$/g, '').trim();
        if (generated === '') generated = 'Hmm, interesting. Tell me more.';

        // Save conversation history
        history.push({ user: prompt, assistant: generated });
        // Keep only last 10 exchanges to avoid token explosion
        if (history.length > 10) history = history.slice(-10);
        conversations.set(conversationId, history);

        return { success: true, reply: generated };
    } catch (error) {
        console.error('Hugging Face API error:', error.message);
        if (error.response) {
            console.error('Status:', error.response.status);
            console.error('Data:', error.response.data);
        }
        // Fallback responses if API fails
        let fallback = "I'm having trouble connecting to my brain. Please check your internet or try again later.";
        if (error.response && error.response.status === 401) {
            fallback = "API token missing or invalid. Get a free token from huggingface.co/settings/tokens and set HF_API_TOKEN in .env file.";
        } else if (error.response && error.response.status === 503) {
            fallback = "The AI model is currently loading. Wait a few seconds and try again.";
        }
        return { success: false, reply: fallback, error: error.message };
    }
}

// API endpoint: POST /chat
app.post('/chat', async (req, res) => {
    const { message, conversationId } = req.body;
    if (!message || message.trim() === '') {
        return res.status(400).json({ error: 'Message cannot be empty' });
    }
    const convId = conversationId || 'default';
    const result = await callHuggingFace(message, convId);
    if (result.success) {
        res.json({ reply: result.reply });
    } else {
        res.status(500).json({ error: result.reply });
    }
});

// Endpoint to clear conversation history
app.post('/clear', (req, res) => {
    const { conversationId } = req.body;
    if (conversationId) {
        conversations.delete(conversationId);
    } else {
        // Clear all if no ID provided (be careful)
        conversations.clear();
    }
    res.json({ success: true });
});

// ========== NEW: Image generation endpoint ==========
app.post('/generate-image', async (req, res) => {
    const { prompt } = req.body;
    if (!prompt || prompt.trim() === '') {
        return res.status(400).json({ error: 'Prompt cannot be empty' });
    }

    const IMG_API_URL = 'https://api-inference.huggingface.co/models/runwayml/stable-diffusion-v1-5';
    
    try {
        const response = await axios.post(
            IMG_API_URL,
            { inputs: prompt },
            {
                headers: {
                    'Authorization': `Bearer ${HF_API_TOKEN}`,
                    'Content-Type': 'application/json'
                },
                responseType: 'arraybuffer',
                timeout: 60000
            }
        );

        const base64Image = Buffer.from(response.data, 'binary').toString('base64');
        const imageUrl = `data:image/png;base64,${base64Image}`;
        res.json({ image: imageUrl });
    } catch (error) {
        console.error('Image gen error:', error.message);
        let errorMsg = 'Image generation failed. Try again.';
        if (error.response && error.response.status === 401) errorMsg = 'API token invalid. Check .env';
        if (error.response && error.response.status === 503) errorMsg = 'Model loading – wait 20 seconds and retry.';
        res.status(500).json({ error: errorMsg });
    }
});
// ========== End of image generation endpoint ==========

// Serve the main HTML for any unmatched routes (SPA style)
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start server
app.listen(PORT, () => {
    console.log(`🚀 AI Chat Server running on http://localhost:${PORT}`);
    console.log(`⚠️  Get a Hugging Face API token at https://huggingface.co/settings/tokens and set HF_API_TOKEN in .env for better reliability`);
});