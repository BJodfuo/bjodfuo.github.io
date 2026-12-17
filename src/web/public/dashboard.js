let currentTargetId = null;
let currentTargetType = null;
let statsInterval = null;
let logsInterval = null;
let messagesInterval = null;
let allMessages = [];
let isLoadingMessages = false;
let canLoadMoreMessages = true;
let shouldForceScroll = false;
let activeReplyMessageId = null;

// ==========================================
// ATTACHMENT & EMBED STATE MANAGEMENT
// ==========================================
let pendingFiles = [];
let pendingEmbed = null;

function stopAllIntervals() {
    if (statsInterval) clearInterval(statsInterval);
    if (logsInterval) clearInterval(logsInterval);
    if (messagesInterval) clearInterval(messagesInterval);
}

async function initDashboard() {
    try {
        const res = await fetch('/api/stats');
        
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }

        if (!res.ok) return;

        const data = await res.json();

        window.botCustomEmojis = data.emojis || [];
        window.botCustomStickers = data.stickers || [];
        
        // Re-render pickers if state changed
        if (typeof renderMainPickers === 'function') {
            renderMainPickers();
        }

        document.getElementById('ping-badge').innerText = `Ping: ${data.ping} ms`;
        document.getElementById('bot-tag').innerText = data.tag;
        document.getElementById('guilds-count').innerText = data.guildsCount;
        document.getElementById('members-count').innerText = data.totalMembers;

        const selector = document.getElementById('guild-selector');
        const previousSelection = selector.value;
        
        selector.innerHTML = '<option value="">-- Choose Server Context --</option>';
        if (Array.isArray(data.guilds)) {
            data.guilds.forEach(g => {
                selector.innerHTML += `<option value="${g.id}">${escapeHTML(g.name)}</option>`;
            });
        }

        if (previousSelection) {
            selector.value = previousSelection;
        }
    } catch (err) {
        console.error("Link state offline.", err);
    }
}

// ==========================================
// PER-SERVER CONFIGURATION (Firestore)
// ==========================================
let currentGuildConfig = null;

function getSelectedGuildId() {
    return document.getElementById('guild-selector')?.value || '';
}

async function handleGuildSelected() {
    const guildId = getSelectedGuildId();
    const configPanel = document.getElementById('server-config-panel');

    if (!guildId) {
        if (configPanel) configPanel.classList.add('d-none');
        currentGuildConfig = null;
        fetchChannels();
        return;
    }

if (configPanel) configPanel.classList.remove('d-none');
    await loadServerConfig();
    fetchChannels();
}

// Toggle (collapse/expand) the Server Config panel body
function toggleServerConfig() {
    const body = document.getElementById('server-config-body');
    const icon = document.getElementById('server-config-toggle-icon');
    const btn = document.getElementById('server-config-toggle-btn');

    if (!body) return;

    const isCollapsed = body.classList.toggle('d-none');
    if (icon) {
        icon.classList.toggle('fa-chevron-up', isCollapsed);
        icon.classList.toggle('fa-chevron-down', !isCollapsed);
    }
    if (btn) {
        btn.title = isCollapsed ? 'Show Config' : 'Hide Config';
    }
}

async function loadServerConfig() {
    const guildId = getSelectedGuildId();
    if (!guildId) return;

    const statusEl = document.getElementById('server-config-status');
    if (statusEl) statusEl.innerText = 'Loading config...';

    try {
        const res = await fetch(`/api/servers/${guildId}/config`);
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }
        if (!res.ok) {
            if (statusEl) statusEl.innerText = '❌ Failed to load config.';
            return;
        }

        const data = await res.json();
        currentGuildConfig = data.config || {};

        const aiToggle = document.getElementById('config-ai-auto-reply');
        const instrTextarea = document.getElementById('config-auto-review-instr');
        const logInput = document.getElementById('config-auto-review-log');
        const counter = document.getElementById('config-instr-counter');

if (aiToggle) aiToggle.checked = currentGuildConfig.aiAutoReply !== false;
        if (instrTextarea) instrTextarea.value = currentGuildConfig.autoReviewInstructions || '';
        if (logInput) logInput.value = currentGuildConfig.autoReviewLogChannel || '';
        if (counter) counter.innerText = instrTextarea ? instrTextarea.value.length : 0;

        if (typeof renderAppQuestions === 'function') renderAppQuestions();

        if (statusEl) statusEl.innerText = '✅ Config loaded.';
    } catch (err) {
        console.error("Failed to load server config:", err);
        if (statusEl) statusEl.innerText = '❌ Config load error.';
    }
}

async function saveAiAutoReply() {
    const guildId = getSelectedGuildId();
    if (!guildId) return;

    const aiToggle = document.getElementById('config-ai-auto-reply');
    const statusEl = document.getElementById('server-config-status');
    const newState = aiToggle ? aiToggle.checked : true;

    try {
        const res = await fetch(`/api/servers/${guildId}/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ aiAutoReply: newState })
        });
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }
        const data = await res.json();
        if (data.success) {
            if (statusEl) statusEl.innerText = `✅ AI Auto-Reply ${newState ? 'ENABLED' : 'DISABLED'}.`;
        } else {
            if (statusEl) statusEl.innerText = `❌ ${data.error || 'Update failed.'}`;
        }
    } catch (err) {
        console.error("Failed to save AI auto-reply:", err);
        if (statusEl) statusEl.innerText = '❌ Network error.';
    }
}

async function saveServerConfig() {
    const guildId = getSelectedGuildId();
    if (!guildId) return;

    const instrTextarea = document.getElementById('config-auto-review-instr');
    const logInput = document.getElementById('config-auto-review-log');
    const statusEl = document.getElementById('server-config-status');

    const instructions = instrTextarea ? instrTextarea.value : '';
    const logChannel = logInput ? logInput.value.trim() : '';

    if (instructions.length > 1024) {
        if (statusEl) statusEl.innerText = '❌ Instructions exceed 1024 characters.';
        return;
    }

    try {
        const res = await fetch(`/api/servers/${guildId}/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                autoReviewInstructions: instructions,
                autoReviewLogChannel: logChannel
            })
        });
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }
        const data = await res.json();
        if (data.success) {
            if (statusEl) statusEl.innerText = '✅ Config saved successfully.';
        } else {
            if (statusEl) statusEl.innerText = `❌ ${data.error || 'Save failed.'}`;
        }
    } catch (err) {
        console.error("Failed to save server config:", err);
        if (statusEl) statusEl.innerText = '❌ Network error.';
    }
}

// Live character counter for instructions textarea
document.addEventListener('input', function(e) {
    if (e.target && e.target.id === 'config-auto-review-instr') {
        const counter = document.getElementById('config-instr-counter');
        if (counter) counter.innerText = e.target.value.length;
    }
});

// ==========================================
// APPLICATION FORM QUESTIONS EDITOR
// ==========================================
const DEFAULT_APP_QUESTIONS = [
    { id: 'discord_username', label: 'Discord Username', type: 'text', required: true, placeholder: 'e.g. yourusername' },
    { id: 'discord_id', label: 'Discord User ID', type: 'text', required: true, placeholder: 'e.g. 123456789012345678' },
    { id: 'age', label: 'Your Age', type: 'text', required: true, placeholder: 'e.g. 18' },
    { id: 'why_join', label: 'Why do you want to join?', type: 'textarea', required: true, placeholder: 'Tell us why...' },
    { id: 'experience', label: 'Experience / What can you bring?', type: 'textarea', required: true, placeholder: 'Share your skills...' },
    { id: 'referral', label: 'How did you hear about us?', type: 'text', required: false, placeholder: 'e.g. friend, YouTube, game' }
];

function renderAppQuestions() {
    const container = document.getElementById('app-questions-list');
    if (!container) return;

    const questions = (currentGuildConfig && Array.isArray(currentGuildConfig.applicationQuestions) && currentGuildConfig.applicationQuestions.length > 0)
        ? currentGuildConfig.applicationQuestions
        : DEFAULT_APP_QUESTIONS;

    container.innerHTML = '';

    questions.forEach((q, idx) => {
        const row = document.createElement('div');
        row.className = 'app-question-row p-1 rounded border border-secondary';
        row.style.background = '#2b2d31';
        row.innerHTML = `
            <div class="d-flex gap-1 mb-1">
                <input type="text" class="form-control form-control-sm bg-secondary text-light border-0 app-q-label" placeholder="Question label" value="${escapeHTML(q.label || '')}">
                <button class="btn btn-sm btn-outline-danger flex-shrink-0" onclick="removeAppQuestionRow(this)" title="Remove">✕</button>
            </div>
            <div class="d-flex gap-1 align-items-center">
                <input type="text" class="form-control form-control-sm bg-secondary text-light border-0 app-q-id" placeholder="id" value="${escapeHTML(q.id || '')}" style="flex:1;">
                <select class="form-select form-select-sm bg-secondary text-light border-0 app-q-type" style="flex:1;">
                    <option value="text" ${q.type === 'text' ? 'selected' : ''}>Text</option>
                    <option value="textarea" ${q.type === 'textarea' ? 'selected' : ''}>Paragraph</option>
                </select>
                <div class="form-check form-switch d-flex align-items-center m-0" style="flex-shrink:0;">
                    <input class="form-check-input app-q-required" type="checkbox" ${q.required ? 'checked' : ''} title="Required">
                </div>
            </div>
            <input type="text" class="form-control form-control-sm bg-secondary text-light border-0 mt-1 app-q-placeholder" placeholder="Placeholder (optional)" value="${escapeHTML(q.placeholder || '')}">
        `;
        container.appendChild(row);
    });
}

function addAppQuestionRow() {
    const container = document.getElementById('app-questions-list');
    if (!container) return;

    if (!currentGuildConfig) currentGuildConfig = {};
    if (!Array.isArray(currentGuildConfig.applicationQuestions)) {
        currentGuildConfig.applicationQuestions = Array.isArray(currentGuildConfig.applicationQuestions)
            ? currentGuildConfig.applicationQuestions
            : DEFAULT_APP_QUESTIONS.map(q => ({ ...q }));
    }
    currentGuildConfig.applicationQuestions.push({ id: '', label: '', type: 'text', required: false, placeholder: '' });
    renderAppQuestions();
}

function removeAppQuestionRow(btn) {
    const row = btn.closest('.app-question-row');
    if (!row || !currentGuildConfig || !Array.isArray(currentGuildConfig.applicationQuestions)) return;
    const idx = Array.from(row.parentElement.children).indexOf(row);
    if (idx >= 0) currentGuildConfig.applicationQuestions.splice(idx, 1);
    renderAppQuestions();
}

function resetAppQuestions() {
    if (!confirm('Reset application questions to the default set?')) return;
    if (!currentGuildConfig) currentGuildConfig = {};
    currentGuildConfig.applicationQuestions = DEFAULT_APP_QUESTIONS.map(q => ({ ...q }));
    renderAppQuestions();
}

async function saveAppQuestions() {
    const guildId = getSelectedGuildId();
    if (!guildId) return;

    const rows = document.querySelectorAll('#app-questions-list .app-question-row');
    const questions = [];

    rows.forEach(row => {
        const label = row.querySelector('.app-q-label')?.value.trim();
        if (!label) return;
        questions.push({
            id: row.querySelector('.app-q-id')?.value.trim() || ('q_' + questions.length),
            label,
            type: row.querySelector('.app-q-type')?.value || 'text',
            required: row.querySelector('.app-q-required')?.checked || false,
            placeholder: row.querySelector('.app-q-placeholder')?.value.trim() || undefined
        });
    });

    if (questions.length === 0) {
        alert('Please add at least one question.');
        return;
    }

    const statusEl = document.getElementById('server-config-status');
    try {
        const res = await fetch(`/api/servers/${guildId}/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ applicationQuestions: questions })
        });
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }
        const data = await res.json();
        if (data.success) {
            if (statusEl) statusEl.innerText = `✅ Saved ${questions.length} questions.`;
            currentGuildConfig = data.config || currentGuildConfig;
            renderAppQuestions();
        } else {
            if (statusEl) statusEl.innerText = `❌ ${data.error || 'Save failed.'}`;
        }
    } catch (err) {
        console.error('Failed to save application questions:', err);
        if (statusEl) statusEl.innerText = '❌ Network error.';
    }
}

async function fetchChannels() {
    const guildId = document.getElementById('guild-selector').value;
    const channelsContainer = document.getElementById('channels-list');
    
    if (!guildId) {
        channelsContainer.innerHTML = '<div class="text-muted small p-2">Choose a server above.</div>';
        clearTarget();
        return;
    }

    try {
        const res = await fetch(`/api/guild/${guildId}/channels`);
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }
        if (!res.ok) return;

        const channels = await res.json();

        if (!Array.isArray(channels) || channels.length === 0) {
            channelsContainer.innerHTML = '<div class="text-danger small p-2">No accessible channels.</div>';
            return;
        }

        channelsContainer.innerHTML = '';
        channels.forEach(ch => {
            const safeName = escapeHTML(ch.name);
            channelsContainer.innerHTML += `
                <div class="channel-item" onclick="selectTarget('${ch.id}', '#${safeName.replace(/'/g, "\\'")}', 'channel')" id="target-${ch.id}">
                    <span class="me-2 text-muted">#</span> ${safeName}
                </div>
            `;
        });
    } catch (err) {
        channelsContainer.innerHTML = '<div class="text-danger small p-2">Failed fetching channels.</div>';
    }
}

function selectTarget(id, name, type) {
    if (currentTargetId) {
        const prev = document.getElementById(`target-${currentTargetId}`);
        if (prev) prev.classList.remove('active-target');
    }

    currentTargetId = id;
    currentTargetType = type;
    allMessages = [];
    canLoadMoreMessages = true;
    shouldForceScroll = true; 

    const currentElement = document.getElementById(`target-${id}`);
    if (currentElement) currentElement.classList.add('active-target');

    document.getElementById('chat-header-title').innerText = `${type === 'channel' ? '#' : '👤'} ${name}`;
    document.getElementById('chat-header-desc').innerText = `Target Protocol Node: ID ${id}`;
    
    checkInputState();

    loadMessages();
    if (messagesInterval) clearInterval(messagesInterval);
    messagesInterval = setInterval(loadMessages, 3500);
}

// ==========================================
// EMOJI PARSER & MARKUP HELPERS
// ==========================================
function parseCustomEmojisInText(text) {
    if (!text) return '';

    // 1. Replace Animated Custom Emojis <a:name:id> or &lt;a:name:id&gt; with .gif CDN URLs
    let parsed = text.replace(/(?:&lt;|<)a:([a-zA-Z0-9_]+):(\d+)(?:&gt;|>)/g, (match, name, id) => {
        return `<img src="https://cdn.discordapp.com/emojis/${id}.gif" alt=":${name}:" title=":${name}:" style="width: 22px; height: 22px; object-fit: contain; vertical-align: -0.3em; display: inline-block;">`;
    });

    // 2. Replace Static Custom Emojis <:name:id> or &lt;:name:id&gt; with .png CDN URLs
    parsed = parsed.replace(/(?:&lt;|<):([a-zA-Z0-9_]+):(\d+)(?:&gt;|>)/g, (match, name, id) => {
        return `<img src="https://cdn.discordapp.com/emojis/${id}.png" alt=":${name}:" title=":${name}:" style="width: 22px; height: 22px; object-fit: contain; vertical-align: -0.3em; display: inline-block;">`;
    });

    return parsed;
}

function getEmojiMarkup(emojiStr) {
    if (!emojiStr) return '';

    let clean = String(emojiStr).trim();

    // 1. Match Animated Tags <a:name:id> or &lt;a:name:id&gt; -> .gif
    const animMatch = clean.match(/(?:&lt;|<)?a:(\w+):(\d+)(?:&gt;|>)?/);
    if (animMatch) {
        const id = animMatch[2];
        const name = animMatch[1];
        return `<img src="https://cdn.discordapp.com/emojis/${id}.gif" alt=":${escapeHTML(name)}:" title=":${escapeHTML(name)}:" style="width: 18px; height: 18px; object-fit: contain; vertical-align: text-top; margin-right: 4px;">`;
    }

    // 2. Match Static Tags <:name:id> or &lt;:name:id&gt; -> .png
    const staticMatch = clean.match(/(?:&lt;|<)?:(\w+):(\d+)(?:&gt;|>)?/);
    if (staticMatch) {
        const id = staticMatch[2];
        const name = staticMatch[1];
        return `<img src="https://cdn.discordapp.com/emojis/${id}.png" alt=":${escapeHTML(name)}:" title=":${escapeHTML(name)}:" style="width: 18px; height: 18px; object-fit: contain; vertical-align: text-top; margin-right: 4px;">`;
    }

    // 3. Fallback: Search inside window.botCustomEmojis cache
    if (window.botCustomEmojis && window.botCustomEmojis.length > 0) {
        const plainId = clean.replace(/\D/g, '');
        const found = window.botCustomEmojis.find(e => 
            e.id === plainId || 
            e.id === clean || 
            e.name.toLowerCase() === clean.toLowerCase()
        );

        if (found) {
            const ext = found.animated ? 'gif' : 'png';
            const imgUrl = `https://cdn.discordapp.com/emojis/${found.id}.${ext}`;
            return `<img src="${imgUrl}" alt="${escapeHTML(found.name)}" title=":${escapeHTML(found.name)}:" style="width: 18px; height: 18px; object-fit: contain; vertical-align: text-top; margin-right: 4px;">`;
        }
    }

    // Standard Unicode emoji fallback
    return escapeHTML(emojiStr);
}

function toggleEmojiPicker(event, messageId) {
    event.stopPropagation();
    window.activeReactionMessageId = messageId;
    
    let picker = document.getElementById('global-emoji-picker');
    
    if (!picker) {
        picker = document.createElement('div');
        picker.id = 'global-emoji-picker';
        picker.className = 'card border-secondary shadow p-2';
        picker.style.cssText = 'position: absolute; z-index: 1050; width: 285px; background: #1e1f22; border: 1px solid #313338; border-radius: 8px;';
        document.body.appendChild(picker);
    }
    
    if (picker.style.display === 'block' && window.currentPickerMessageId === messageId) {
        hideEmojiPicker();
        return;
    }
    
    window.currentPickerMessageId = messageId;
    
    const rect = event.target.getBoundingClientRect();
    picker.style.top = `${rect.bottom + window.scrollY + 5}px`;
    picker.style.left = `${Math.max(10, rect.left + window.scrollX - 240)}px`;
    picker.style.display = 'block';
    
    const standardEmojis = ["👍", "🔥", "👀", "❤️", "😂", "😭", "🎉", "🚀", "🤔", "💀", "✅", "❌", "👏", "🙏", "⭐", "💩"];
    let standardHtml = standardEmojis.map(e => `
        <button class="btn p-0 m-0 d-flex align-items-center justify-content-center" style="font-size: 1.25rem; width: 32px; height: 32px; background: #2b2d31; border: none; border-radius: 4px;" onclick="executeReactionDirect('${e}')">${e}</button>
    `).join('');
    
    let customHtml = '';
    if (window.botCustomEmojis && window.botCustomEmojis.length > 0) {
        customHtml = window.botCustomEmojis.map(e => `
            <button class="btn p-0 m-0 d-flex align-items-center justify-content-center text-center" title=":${escapeHTML(e.name)}:" style="width: 32px; height: 32px; background: #2b2d31; border: none; border-radius: 4px;" onclick="executeReactionDirect('${e.id}')">
                <img src="${e.url}" alt="${escapeHTML(e.name)}" style="width: 22px; height: 22px; object-fit: contain;">
            </button>
        `).join('');
    } else {
        customHtml = `<div class="text-muted small p-1 w-100" style="font-size: 0.75rem;">No custom server emojis cached.</div>`;
    }
    
    picker.innerHTML = `
        <div class="d-flex justify-content-between align-items-center mb-2 pb-1" style="border-bottom: 1px solid #313338;">
            <span class="small fw-bold text-muted" style="font-size: 0.7rem; letter-spacing: 0.5px;">ADD REACTION</span>
            <button class="btn btn-sm text-danger p-0 border-0 m-0" style="font-size: 0.85rem; line-height: 1;" onclick="hideEmojiPicker()">✕</button>
        </div>
        <div style="max-height: 220px; overflow-y: auto; overflow-x: hidden; padding-right: 2px;">
            <div class="text-muted fw-bold mb-1" style="font-size: 0.65rem; text-transform: uppercase;">Standard</div>
            <div class="d-flex flex-wrap gap-1 mb-2">${standardHtml}</div>
            <div class="text-muted fw-bold mb-1" style="font-size: 0.65rem; text-transform: uppercase;">Custom Guild Emojis</div>
            <div class="d-flex flex-wrap gap-1">${customHtml}</div>
        </div>
    `;
}

function hideEmojiPicker() {
    const picker = document.getElementById('global-emoji-picker');
    if (picker) picker.style.display = 'none';
}

document.addEventListener('click', function(e) {
    const picker = document.getElementById('global-emoji-picker');
    if (picker && picker.style.display === 'block') {
        if (!picker.contains(e.target) && !e.target.classList.contains('react-btn')) {
            hideEmojiPicker();
        }
    }
});

async function executeReactionDirect(emojiIdentifier) {
    if (!currentTargetId || !window.activeReactionMessageId) return;
    hideEmojiPicker();
    
    try {
        const res = await fetch('/api/reaction/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ 
                channelId: currentTargetId, 
                messageId: window.activeReactionMessageId,
                emoji: emojiIdentifier
            })
        });

        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }

        const data = await res.json();
        if (data.success) {
            appendConsole(`[REACTION]: Dispatched payload marker [${emojiIdentifier}] successfully.`);
            loadMessages();
        } else {
            alert(`Reaction Refused: ${data.error}`);
        }
    } catch (err) {
        console.error("Reaction pipeline communication failure:", err);
    }
}

async function loadMessages(loadMore = false) {
    if (!currentTargetId || isLoadingMessages) return;
    isLoadingMessages = true;

    const container = document.getElementById('messages-container');
    const activeItems = container.querySelectorAll('.message-item');
    const existingMessageIds = Array.from(activeItems).map(el => el.dataset.id);
    
    const preScrollHeight = container.scrollHeight;
    const preScrollTop = container.scrollTop;

    try {
        let beforeParam = '';
        if (loadMore) {
            const firstMessageEl = container.querySelector('.message-item');
            if (firstMessageEl && firstMessageEl.dataset.id) {
                beforeParam = `&before=${firstMessageEl.dataset.id}`;
            }
        }

        const url = currentTargetType === 'channel' 
            ? `/api/channel/${currentTargetId}/messages?limit=50${beforeParam}`
            : `/api/user/${currentTargetId}/messages?limit=50${beforeParam}`;

        const res = await fetch(url);
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }

        if (!res.ok) {
            console.warn(`[CHAT SYNC WARNING]: Server returned HTTP status ${res.status}`);
            return;
        }

        const messages = await res.json();

        // 🛡️ CRITICAL GUARD: Ensure backend returned an Array payload
        if (!Array.isArray(messages)) {
            console.warn("[CHAT SYNC WARNING]: Received non-array response from server:", messages);
            return;
        }

        if (messages.length === 0) {
            if (loadMore) {
                canLoadMoreMessages = false;
                const indicator = container.querySelector('.scroll-load-indicator');
                if (indicator) indicator.remove();
            }
            return;
        }

        messages.forEach(msg => {
            if (existingMessageIds.includes(msg.id)) {
                const msgEl = container.querySelector(`.message-item[data-id="${msg.id}"]`);
                if (msgEl) {
                    let reactionsContainer = msgEl.querySelector('.message-reactions');
                    
                    if (msg.reactions && msg.reactions.length > 0) {
                        const reactionsHtml = msg.reactions.map(r => `
                            <span class="reaction-badge ${r.reacted ? 'reacted' : ''}" 
                                  onclick="toggleReaction('${currentTargetId}', '${msg.id}', '${r.emoji}', ${r.reacted})">
                                ${getEmojiMarkup(r.emoji)} <span class="reaction-count-val">${r.count}</span>
                            </span>
                        `).join('');
                        
                        if (reactionsContainer) {
                            reactionsContainer.innerHTML = reactionsHtml;
                        } else {
                            msgEl.insertAdjacentHTML('beforeend', `<div class="message-reactions">${reactionsHtml}</div>`);
                        }
                    } else if (reactionsContainer) {
                        reactionsContainer.remove();
                    }
                }
            }
        });

        const newMessages = messages.filter(m => !existingMessageIds.includes(m.id));

        const getMsgHtml = (msg) => {
            let mediaContentHtml = '';

            // 1. Offloaded Sticker Rendering
            if (msg.stickers && msg.stickers.length > 0) {
                mediaContentHtml += msg.stickers.map(sticker => {
                    const stickerName = escapeHTML(sticker.name || 'Sticker');
                    const stickerUrl = getStickerUrl(sticker);
                    
                    if (!stickerUrl) {
                        return `<div class="my-1"><span class="text-muted small">✨ [Sticker: ${stickerName}]</span></div>`;
                    }
                    
                    return `
                        <div class="message-sticker-attachment my-2" style="background: rgba(255,255,255,0.03); padding: 8px; border-radius: 8px; display: inline-block;">
                            <img src="${stickerUrl}" 
                                 alt="${stickerName}" 
                                 loading="lazy"
                                 decoding="async"
                                 title="Sticker: ${stickerName}" 
                                 onerror="this.onerror=null; this.parentElement.innerHTML='<span style=&quot;color: #6c757d; font-size: 0.8em;&quot;>✨ [Sticker: ${stickerName}]</span>';"
                                 style="max-width: 120px; max-height: 120px; object-fit: contain; display: block;" />
                        </div>
                    `;
                }).join('');
            }

            // 2. Offloaded Attachment Rendering (Lazy Loaded & Un-preloaded Video/Audio)
            if (msg.attachments && msg.attachments.length > 0) {
                mediaContentHtml += msg.attachments.map(attachment => {
                    const url = attachment.url;
                    const filename = escapeHTML(attachment.name || 'file');
                    const ext = filename.split('.').pop().toLowerCase();

                    const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'];
                    const videoExts = ['mp4', 'webm', 'mov', 'ogg'];
                    const audioExts = ['mp3', 'wav', 'ogg', 'm4a', 'flac'];

                    if (imageExts.includes(ext)) {
                        return `
                            <div class="message-image-attachment my-2">
                                <img src="${url}" 
                                     alt="${filename}" 
                                     loading="lazy" 
                                     decoding="async"
                                     style="max-width: 100%; max-height: 350px; border-radius: 8px; object-fit: contain;" />
                            </div>
                        `;
                    } 
                    else if (videoExts.includes(ext)) {
                        return `
                            <div class="message-video-attachment my-2" style="max-width: 550px;">
                                <video controls preload="metadata" style="width: 100%; max-height: 350px; border-radius: 8px; background: #000;">
                                    <source src="${url}" type="video/${ext === 'mov' ? 'mp4' : ext}">
                                    Your browser does not support the video tag.
                                </video>
                            </div>
                        `;
                    }
                    else if (audioExts.includes(ext)) {
                        return `
                            <div class="message-audio-attachment my-2" style="max-width: 400px; background: #2b2d31; padding: 10px; border-radius: 8px; border: 1px solid #4f545c;">
                                <span class="d-block small text-muted mb-1 text-truncate">🎵 ${filename}</span>
                                <audio controls preload="none" style="width: 100%;">
                                    <source src="${url}" type="audio/${ext === 'm4a' ? 'mp4' : ext}">
                                    Your browser does not support the audio element.
                                </audio>
                            </div>
                        `;
                    } 
                    else {
                        return `
                            <div class="message-file-attachment my-2 d-inline-flex align-items-center gap-3" 
                                 style="background: #2b2d31; border: 1px solid #383a40; padding: 12px; border-radius: 8px; min-width: 250px; max-width: 400px;">
                                <span style="font-size: 1.5rem;">📄</span>
                                <div class="overflow-hidden">
                                    <a href="${url}" target="_blank" rel="noopener noreferrer" class="text-neon-blue fw-bold d-block text-truncate text-decoration-none small">${filename}</a>
                                    <span class="text-muted" style="font-size: 0.75rem;">Click to download file</span>
                                </div>
                            </div>
                        `;
                    }
                }).join('');
            }

            // 3. Embeds
            if (msg.embeds && msg.embeds.length > 0) {
                mediaContentHtml += msg.embeds.map(emb => {
                    const borderHex = emb.color ? '#' + emb.color.toString(16).padStart(6, '0') : '#5865f2';
                    return `
                        <div class="my-2 p-3 rounded" style="background:#2b2d31; border-left:4px solid ${borderHex}; max-width: 520px;">
                            ${emb.author ? `<div class="small text-muted mb-1 fw-bold">${escapeHTML(emb.author.name || emb.author)}</div>` : ''}
                            ${emb.title ? `<div class="fw-bold mb-1 text-light">${escapeHTML(emb.title)}</div>` : ''}
                            ${emb.description ? `<div class="small text-muted mb-2">${escapeHTML(emb.description)}</div>` : ''}
                            ${emb.image ? `<img src="${emb.image.url}" loading="lazy" style="max-width:100%; border-radius:4px;" class="mb-2">` : ''}
                            ${emb.footer ? `<div class="small text-muted mt-1" style="font-size: 0.75rem;">${escapeHTML(emb.footer.text || emb.footer)}</div>` : ''}
                        </div>
                    `;
                }).join('');
            }

            // 4. Polls
            if (msg.poll) {
                mediaContentHtml += renderPollMarkup(msg.poll, currentTargetId, msg.id);
            }

            let rawEscapedContent = escapeHTML(msg.content || '');
            let displayContent = (typeof parseCustomEmojisInText === 'function') 
                ? parseCustomEmojisInText(rawEscapedContent) 
                : rawEscapedContent;

            if (!displayContent.trim() && !mediaContentHtml) {
                displayContent = `<span style="color: #6c757d; font-style: italic; opacity: 0.5; font-size: 0.85em;">(Empty message payload)</span>`;
            }

            const authorNameEscaped = escapeHTML(msg.authorName || 'Unknown User');

            return `
                <div class="message-item" data-id="${msg.id}" data-timestamp="${msg.timestamp}">
                    <div class="message-author d-flex align-items-center">
                        <img src="${msg.authorAvatar || ''}" loading="lazy" alt="avatar" class="message-avatar">
                        <span class="message-author-name" onclick="showUserInfo('${msg.authorId}', '${authorNameEscaped.replace(/'/g, "\\'")}')">${authorNameEscaped}</span>
                        <span class="message-timestamp">${new Date(msg.timestamp).toLocaleTimeString()}</span>
                        
                        <div class="message-management-actions ms-3">
                            <button class="btn btn-sm py-0 px-1 btn-outline-primary" style="font-size: 0.7rem; font-weight: bold;" onclick="setReplyTarget('${msg.id}', '${authorNameEscaped.replace(/'/g, "\\'")}')">Reply</button>
                            <button class="btn btn-sm py-0 px-1 btn-outline-warning ms-1 react-btn" style="font-size: 0.7rem; font-weight: bold;" onclick="toggleEmojiPicker(event, '${msg.id}')">React</button>
                            <button class="btn btn-sm py-0 px-1 btn-outline-danger ms-1" style="font-size: 0.7rem; font-weight: bold;" onclick="triggerMessageDelete('${msg.id}')">Delete</button>
                        </div>
                    </div>
                    <div class="message-content">${displayContent}</div>
                    ${mediaContentHtml}
                    ${msg.reactions && msg.reactions.length > 0 ? `
                        <div class="message-reactions">
                            ${msg.reactions.map(r => `
                                <span class="reaction-badge ${r.reacted ? 'reacted' : ''}" 
                                      onclick="toggleReaction('${currentTargetId}', '${msg.id}', '${r.emoji}', ${r.reacted})">
                                    ${getEmojiMarkup(r.emoji)} <span class="reaction-count-val">${r.count}</span>
                                </span>
                            `).join('')}
                        </div>
                    ` : ''}
                </div>
            `;
        };

        const isAtBottom = container.scrollHeight - container.clientHeight <= container.scrollTop + 50;

        if (loadMore) {
            if (newMessages.length > 0) {
                newMessages.sort((a, b) => a.timestamp - b.timestamp);
                const html = newMessages.map(getMsgHtml).join('');
                const indicator = container.querySelector('.scroll-load-indicator');
                if (indicator) {
                    indicator.insertAdjacentHTML('afterend', html);
                } else {
                    container.insertAdjacentHTML('afterbegin', html);
                }
                container.scrollTop = preScrollTop + (container.scrollHeight - preScrollHeight);
            }
            canLoadMoreMessages = messages.length === 50;
        } else {
            if (activeItems.length === 0 || shouldForceScroll) {
                const sortedMessages = [...messages].sort((a, b) => a.timestamp - b.timestamp);
                container.innerHTML = sortedMessages.map(getMsgHtml).join('');
                
                if (messages.length === 50 && !container.querySelector('.scroll-load-indicator')) {
                    container.insertAdjacentHTML('afterbegin', '<div class="scroll-load-indicator text-center py-2 text-primary" onclick="loadMessages(true)" style="cursor: pointer; border-bottom: 1px solid #4e5058; margin-bottom: 15px;">📜 Load older messages</div>');
                }
                
                container.scrollTop = container.scrollHeight;
                shouldForceScroll = false;
            } else {
                if (newMessages.length > 0) {
                    newMessages.sort((a, b) => a.timestamp - b.timestamp);
                    let adjustedScrollForTopInsert = false;

                    newMessages.forEach(msg => {
                        const msgHtml = getMsgHtml(msg);
                        const currentItems = container.querySelectorAll('.message-item');
                        
                        let inserted = false;
                        for (let item of currentItems) {
                            const itemTimestamp = parseInt(item.dataset.timestamp);
                            if (itemTimestamp > msg.timestamp) {
                                item.insertAdjacentHTML('beforebegin', msgHtml);
                                inserted = true;
                                adjustedScrollForTopInsert = true;
                                break;
                            }
                        }
                        
                        if (!inserted) {
                            container.insertAdjacentHTML('beforeend', msgHtml);
                        }
                    });

                    if (adjustedScrollForTopInsert && !isAtBottom) {
                        container.scrollTop = preScrollTop + (container.scrollHeight - preScrollHeight);
                    } else if (isAtBottom) {
                        container.scrollTop = container.scrollHeight;
                    }
                }
            }
        }
    } catch (err) {
        console.error("Critical chat synchronization error:", err);
    } finally {
        isLoadingMessages = false;
    }
}

function getStickerUrl(sticker) {
    if (!sticker) return '';
    
    // If it's already a valid absolute URL, use it directly
    if (typeof sticker.url === 'string' && (sticker.url.startsWith('http://') || sticker.url.startsWith('https://'))) {
        return sticker.url;
    }
    
    // Fallback: Construct Discord CDN URL using sticker ID
    if (sticker.id) {
        // format_type 4 is GIF; format_type 1, 2, and 3 fallback to PNG CDN rendering
        const ext = sticker.format_type === 4 ? 'gif' : 'png';
        return `https://cdn.discordapp.com/stickers/${sticker.id}.${ext}`;
    }
    
    return '';
}

function renderPollMarkup(poll, channelId, messageId) {
    if (!poll || !poll.answers) return '';

    const totalVotes = poll.answers.reduce((sum, ans) => sum + (ans.voteCount || 0), 0);
    const isEnded = poll.resultsFinalized || (poll.expiry && new Date(poll.expiry) <= new Date());
    const statusBadge = isEnded 
        ? `<span class="badge bg-secondary text-uppercase" style="font-size: 0.65rem;">Closed</span>`
        : `<span class="badge bg-success text-uppercase" style="font-size: 0.65rem;">Active</span>`;

    const optionsHtml = poll.answers.map(ans => {
        const count = ans.voteCount || 0;
        const percentage = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
        const emojiMarkup = ans.emoji ? getEmojiMarkup(ans.emoji) : '🔘';
        const isVoted = ans.votedBySelf ? 'border-primary' : 'border-secondary';

        return `
            <div class="poll-option-card position-relative overflow-hidden mb-2 rounded border ${isVoted} bg-dark p-2" 
                 style="cursor: ${isEnded ? 'default' : 'pointer'}; transition: all 0.2s;">
                <div class="position-absolute top-0 start-0 bottom-0 bg-primary opacity-25" 
                     style="width: ${percentage}%; transition: width 0.4s ease-in-out;"></div>
                <div class="position-relative z-1 d-flex justify-content-between align-items-center text-light">
                    <div class="d-flex align-items-center gap-2">
                        <span class="poll-option-emoji">${emojiMarkup}</span>
                        <span class="fw-semibold">${escapeHTML(ans.text)}</span>
                    </div>
                    <div class="d-flex align-items-center gap-2">
                        <span class="badge bg-secondary" style="font-size: 0.75rem;">${count} ${count === 1 ? 'vote' : 'votes'}</span>
                        <span class="small fw-bold text-muted" style="min-width: 38px; text-align: right;">${percentage}%</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    return `
        <div class="poll-card rounded border border-secondary p-3 my-2 shadow-sm" style="max-width: 500px; background-color: #1e1f22;">
            <div class="d-flex justify-content-between align-items-center mb-2">
                <h6 class="m-0 text-light fw-bold">📊 ${escapeHTML(poll.question?.text || poll.question)}</h6>
                ${statusBadge}
            </div>
            <div class="poll-options-wrapper mt-3">
                ${optionsHtml}
            </div>
            <div class="d-flex justify-content-between align-items-center mt-2 pt-1 border-top border-secondary text-muted small" style="font-size: 0.75rem;">
                <span>Total votes: ${totalVotes}</span>
                <span>${poll.allowMultiselect ? 'Multiple answers allowed' : 'Select one choice'}</span>
            </div>
        </div>
    `;
}

function togglePollEmojiPicker(event, btnElement) {
    event.stopPropagation();
    window.activePollEmojiBtn = btnElement;
    
    let picker = document.getElementById('global-emoji-picker');
    if (!picker) {
        picker = document.createElement('div');
        picker.id = 'global-emoji-picker';
        picker.className = 'card border-secondary shadow p-2';
        picker.style.cssText = 'position: absolute; z-index: 9999; width: 285px; background: #1e1f22; border: 1px solid #313338; border-radius: 8px;';
        document.body.appendChild(picker);
    }
    
    const rect = btnElement.getBoundingClientRect();
    picker.style.top = `${rect.bottom + window.scrollY + 5}px`;
    picker.style.left = `${Math.max(10, rect.left + window.scrollX)}px`;
    picker.style.display = 'block';

    const standardEmojis = ["🔘", "👍", "🔥", "👀", "❤️", "😂", "🎉", "🚀", "🤔", "✅", "❌", "⭐", "1️⃣", "2️⃣", "3️⃣", "4️⃣"];
    let standardHtml = standardEmojis.map(e => `
        <button class="btn p-0 m-0 d-flex align-items-center justify-content-center" style="font-size: 1.25rem; width: 32px; height: 32px; background: #2b2d31; border: none; border-radius: 4px;" onclick="selectPollEmoji('${e}')">${e}</button>
    `).join('');

    let customHtml = '';
    if (window.botCustomEmojis && window.botCustomEmojis.length > 0) {
        customHtml = window.botCustomEmojis.map(e => `
            <button class="btn p-0 m-0 d-flex align-items-center justify-content-center" title=":${escapeHTML(e.name)}:" style="width: 32px; height: 32px; background: #2b2d31; border: none; border-radius: 4px;" onclick="selectPollEmoji('${e.id}')">
                <img src="${e.url}" alt="${escapeHTML(e.name)}" style="width: 22px; height: 22px; object-fit: contain;">
            </button>
        `).join('');
    } else {
        customHtml = `<div class="text-muted small p-1 w-100" style="font-size: 0.75rem;">No custom server emojis.</div>`;
    }

    picker.innerHTML = `
        <div class="d-flex justify-content-between align-items-center mb-2 pb-1" style="border-bottom: 1px solid #313338;">
            <span class="small fw-bold text-muted" style="font-size: 0.7rem; letter-spacing: 0.5px;">SELECT POLL EMOJI</span>
            <button class="btn btn-sm text-danger p-0 border-0 m-0" style="font-size: 0.85rem; line-height: 1;" onclick="hideEmojiPicker()">✕</button>
        </div>
        <div style="max-height: 220px; overflow-y: auto; overflow-x: hidden;">
            <div class="text-muted fw-bold mb-1" style="font-size: 0.65rem; text-transform: uppercase;">Standard</div>
            <div class="d-flex flex-wrap gap-1 mb-2">${standardHtml}</div>
            <div class="text-muted fw-bold mb-1" style="font-size: 0.65rem; text-transform: uppercase;">Custom Guild Emojis</div>
            <div class="d-flex flex-wrap gap-1">${customHtml}</div>
        </div>
    `;
}

function selectPollEmoji(emoji) {
    if (window.activePollEmojiBtn) {
        const emojiSpan = window.activePollEmojiBtn.querySelector('.selected-emoji');
        if (emojiSpan) {
            emojiSpan.innerHTML = getEmojiMarkup(emoji);
            window.activePollEmojiBtn.dataset.selectedEmoji = emoji;
        }
    }
    hideEmojiPicker();
}

function openPollModal() {
    const modalEl = document.getElementById('pollModal');
    if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
        modal.show();
    }
}

function addPollOptionInput() {
    const container = document.getElementById('poll-options-container');
    if (!container) return;
    const currentOptionsCount = container.querySelectorAll('.poll-option-row').length;
    if (currentOptionsCount >= 10) {
        alert("Maximum 10 poll options allowed.");
        return;
    }
    
    const optionRow = document.createElement('div');
    optionRow.className = 'input-group input-group-sm poll-option-row';
    optionRow.innerHTML = `
        <button class="btn btn-outline-secondary text-light poll-emoji-btn" type="button" onclick="togglePollEmojiPicker(event, this)">
            <span class="selected-emoji">🔘</span>
        </button>
        <input type="text" class="form-control bg-secondary text-light border-0 poll-option-field" placeholder="Option ${currentOptionsCount + 1}">
    `;
    container.appendChild(optionRow);
}

async function dispatchPoll() {
    if (!currentTargetId) {
        alert("Select an active server channel to dispatch a poll.");
        return;
    }

    const question = document.getElementById('poll-question-input')?.value.trim();
    const optionRows = document.querySelectorAll('.poll-option-row');
    const options = [];

    optionRows.forEach(row => {
        const input = row.querySelector('.poll-option-field');
        const btn = row.querySelector('.poll-emoji-btn');
        const text = input ? input.value.trim() : '';
        const emoji = btn ? (btn.dataset.selectedEmoji || '🔘') : '🔘';

        if (text) {
            options.push({ text, emoji });
        }
    });

    const duration = parseInt(document.getElementById('poll-duration-select')?.value || '24');
    const allowMultiselect = document.getElementById('poll-multiselect-check')?.checked || false;

    if (!question) return alert("Please enter a question for the poll.");
    if (options.length < 2) return alert("You must provide at least two poll options.");

    try {
        const res = await fetch('/api/poll/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                channelId: currentTargetId,
                question: question,
                options: options,
                duration: duration,
                allowMultiselect: allowMultiselect
            })
        });

        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }

        const data = await res.json();
        if (data.success) {
            const modalEl = document.getElementById('pollModal');
            if (modalEl) {
                const modal = bootstrap.Modal.getInstance(modalEl);
                if (modal) modal.hide();
            }
            document.getElementById('poll-question-input').value = '';
            document.getElementById('poll-options-container').innerHTML = `
                <div class="input-group input-group-sm poll-option-row">
                    <button class="btn btn-outline-secondary text-light poll-emoji-btn" type="button" onclick="togglePollEmojiPicker(event, this)">
                        <span class="selected-emoji">🔘</span>
                    </button>
                    <input type="text" class="form-control bg-secondary text-light border-0 poll-option-field" placeholder="Option 1">
                </div>
                <div class="input-group input-group-sm poll-option-row">
                    <button class="btn btn-outline-secondary text-light poll-emoji-btn" type="button" onclick="togglePollEmojiPicker(event, this)">
                        <span class="selected-emoji">🔘</span>
                    </button>
                    <input type="text" class="form-control bg-secondary text-light border-0 poll-option-field" placeholder="Option 2">
                </div>
            `;
            loadMessages();
        } else {
            alert(`Poll Dispatch Failed: ${data.error || 'Unknown error'}`);
        }
    } catch (err) {
        console.error("Critical poll creation error:", err);
    }
}

// ==========================================
// FILE ATTACHMENT CONTROLS
// ==========================================
function handleFileSelection(event) {
    const files = Array.from(event.target.files);
    pendingFiles = pendingFiles.concat(files);
    renderAttachmentPreviews();
    checkInputState();
    if (event.target) event.target.value = '';
}

function removePendingFile(index) {
    pendingFiles.splice(index, 1);
    renderAttachmentPreviews();
    checkInputState();
}

function renderAttachmentPreviews() {
    const previewBar = document.getElementById('attachment-preview-bar');
    if (!previewBar) return;

    if (pendingFiles.length === 0) {
        previewBar.classList.add('d-none');
        previewBar.classList.remove('d-flex');
        previewBar.innerHTML = '';
        return;
    }

    previewBar.classList.remove('d-none');
    previewBar.classList.add('d-flex');
    previewBar.innerHTML = pendingFiles.map((f, idx) => `
        <div class="badge bg-secondary text-light d-flex align-items-center gap-1 p-2">
            <span>📎 ${escapeHTML(f.name)}</span>
            <span class="ms-1 text-danger" style="cursor:pointer;" onclick="removePendingFile(${idx})">✕</span>
        </div>
    `).join('');
}

// ==========================================
// EMBED BUILDER CONTROLS
// ==========================================
function openEmbedModal() {
    const modalEl = document.getElementById('embedModal');
    if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl) || new bootstrap.Modal(modalEl);
        modal.show();
    }
}

function saveEmbedConfig() {
    pendingEmbed = {
        title: document.getElementById('embed-title-input')?.value.trim() || '',
        description: document.getElementById('embed-desc-input')?.value.trim() || '',
        color: document.getElementById('embed-color-input')?.value || '#5865f2',
        author: document.getElementById('embed-author-input')?.value.trim() || '',
        imageUrl: document.getElementById('embed-image-input')?.value.trim() || '',
        thumbnailUrl: document.getElementById('embed-thumb-input')?.value.trim() || '',
        footer: document.getElementById('embed-footer-input')?.value.trim() || ''
    };

    const statusBar = document.getElementById('embed-status-bar');
    if (statusBar) {
        statusBar.classList.remove('d-none');
        statusBar.classList.add('d-flex');
    }

    const modalEl = document.getElementById('embedModal');
    if (modalEl) {
        const modal = bootstrap.Modal.getInstance(modalEl);
        if (modal) modal.hide();
    }

    checkInputState();
}

function clearEmbedConfig() {
    pendingEmbed = null;

    ['embed-title-input', 'embed-desc-input', 'embed-author-input', 'embed-image-input', 'embed-thumb-input', 'embed-footer-input'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const colorInput = document.getElementById('embed-color-input');
    if (colorInput) colorInput.value = '#5865f2';

    const statusBar = document.getElementById('embed-status-bar');
    if (statusBar) {
        statusBar.classList.add('d-none');
        statusBar.classList.remove('d-flex');
    }

    checkInputState();
}

function checkInputState() {
    const inputField = document.getElementById('message-payload');
    const sendButton = document.getElementById('send-dispatch-btn');

    if (inputField) {
        inputField.disabled = !currentTargetId;
    }
    
    if (!sendButton) return;

    const hasContent = inputField ? inputField.value.trim().length > 0 : false;
    const hasFiles = pendingFiles.length > 0;
    const hasEmbed = pendingEmbed !== null;

    sendButton.disabled = !((hasContent || hasFiles || hasEmbed) && currentTargetId);
}

async function showUserInfo(userId, userName) {
    try {
        const res = await fetch(`/api/user/${userId}/info`);
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }
        if (!res.ok) return;

        const user = await res.json();
        const infoPanel = document.createElement('div');
        infoPanel.className = 'user-info-panel';
        infoPanel.id = 'user-info-panel';
        infoPanel.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: start;">
                <div>
                    <img src="${user.avatar}" alt="avatar" class="user-avatar-large">
                    <div class="user-info-item">
                        <span class="user-info-label">Tag:</span>
                        <span>${escapeHTML(user.tag)}</span>
                    </div>
                    <div class="user-info-item">
                        <span class="user-info-label">ID:</span>
                        <span>${user.id}</span>
                    </div>
                    <div class="user-info-item">
                        <span class="user-info-label">Created:</span>
                        <span>${new Date(user.createdAt).toLocaleDateString()}</span>
                    </div>
                    <div class="user-info-item">
                        <span class="user-info-label">Status:</span>
                        <span>${user.isBot ? '🤖 Bot' : '👤 User'}</span>
                    </div>
                    <div class="user-info-item">
                        <span class="user-info-label">Mutual:</span>
                        <span>${user.mutualGuilds ? user.mutualGuilds.length : 0} guild(s)</span>
                    </div>
                    <button class="close-panel" onclick="document.getElementById('user-info-panel').remove()">Close</button>
                </div>
            </div>
        `;

        const container = document.getElementById('messages-container');
        if (document.getElementById('user-info-panel')) {
            document.getElementById('user-info-panel').remove();
        }
        container.parentElement.appendChild(infoPanel);
    } catch (err) {
        console.error("Failed to load user info:", err);
    }
}

async function toggleReaction(channelId, messageId, emoji, hasReacted) {
    const endpoint = hasReacted ? '/api/reaction/remove' : '/api/reaction/add';

    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channelId, messageId, emoji })
        });

        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }

        const data = await res.json();
        if (data.success) {
            loadMessages(); 
        } else {
            console.error("Reaction toggle refused by server gateway:", data.error);
        }
    } catch (err) {
        console.error("Critical communications error processing reaction toggle:", err);
    }
}

function escapeHTML(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function setDmTarget() {
    const userId = document.getElementById('dm-user-id').value.trim();
    if (!userId) return alert("You must provide a numeric Discord User ID.");
    
    if (currentTargetId) {
        const prev = document.getElementById(`target-${currentTargetId}`);
        if (prev) prev.classList.remove('active-target');
    }

    selectTarget(userId, `User Identity ID: ${userId}`, 'dm');
    document.getElementById('dm-user-id').value = '';
}

function setReplyTarget(messageId, authorName) {
    window.activeReplyMessageId = messageId;
    activeReplyMessageId = messageId;

    const indicator = document.getElementById('reply-indicator');
    const targetNameEl = document.getElementById('reply-user-target');

    if (targetNameEl) {
        targetNameEl.innerText = `@${authorName}`;
    }

    if (indicator) {
        indicator.classList.remove('d-none');
        indicator.classList.add('d-flex');
    }

    const payloadInput = document.getElementById('message-payload');
    if (payloadInput) {
        payloadInput.focus();
    }
}

function cancelReply() {
    window.activeReplyMessageId = null; 
    activeReplyMessageId = null;
    const indicator = document.getElementById('reply-indicator');
    if (indicator) {
        indicator.classList.remove('d-flex');
        indicator.classList.add('d-none');
    }
}

async function triggerMessageDelete(messageId) {
    if (!currentTargetId || !confirm("Are you sure you want to delete this message?")) return;
    try {
        const res = await fetch('/api/message/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channelId: currentTargetId, messageId })
        });
        const data = await res.json();
        if (data.success) {
            appendConsole(`[DELETE]: Message ${messageId} deleted.`);
            loadMessages();
        } else {
            alert(`Delete Failed: ${data.error}`);
        }
    } catch (err) {
        console.error("Failed to delete message:", err);
    }
}

function clearTarget() {
    currentTargetId = null;
    currentTargetType = null;
    allMessages = [];
    pendingFiles = [];
    pendingEmbed = null;
    renderAttachmentPreviews();
    clearEmbedConfig();
    cancelReply();

    if (messagesInterval) clearInterval(messagesInterval);
    document.getElementById('chat-header-title').innerText = "No Active Target Selected";
    document.getElementById('chat-header-desc').innerText = "Choose a channel or enter a Direct Message ID from the left sidebar to start transmitting.";
    document.getElementById('messages-container').innerHTML = '<div class="text-center py-4"><span class="d-block text-muted small mb-1">🤖 READY TO OUTGOING DISPATCH</span><span class="text-muted small">Select a channel to view recent messages, or start transmitting.</span></div>';
    checkInputState();
}

async function transmitPayload(event) {
    if (event) event.preventDefault();
    
    const inputField = document.getElementById('message-payload');
    if (!inputField || !currentTargetId) return;

    const messageContent = inputField.value.trim();
    const hasFiles = pendingFiles.length > 0;
    const hasEmbed = pendingEmbed !== null;

    if (!messageContent && !hasFiles && !hasEmbed) return;

    try {
        const isDM = currentTargetType === 'user' || currentTargetType === 'dm';
        const endpoint = isDM ? '/api/transmit-dm' : '/api/transmit'; 

        const formData = new FormData();
        if (isDM) {
            formData.append('userId', currentTargetId);
        } else {
            formData.append('channelId', currentTargetId);
            if (window.activeReplyMessageId) {
                formData.append('replyTo', window.activeReplyMessageId);
            }
        }

        if (messageContent) formData.append('message', messageContent);
        if (pendingEmbed) formData.append('embed', JSON.stringify(pendingEmbed));

        pendingFiles.forEach(file => {
            formData.append('attachments', file);
        });

        const res = await fetch(endpoint, {
            method: 'POST',
            body: formData
        });

        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }

        if (!res.ok) {
            const errorText = await res.text();
            console.error(`Backend transmission rejected (${res.status}):`, errorText);
            alert(`Message Delivery Failed: Status ${res.status}`);
            return;
        }

        const data = await res.json();
        if (data.success || data.id) {
            inputField.value = ''; 
            pendingFiles = [];
            renderAttachmentPreviews();
            clearEmbedConfig();
            cancelReply();
            checkInputState();
            loadMessages(); 
        } else {
            alert(`Message Delivery Blocked: ${data.error || 'Unknown Error'}`);
        }
    } catch (err) {
        console.error("Critical failure during message dispatch sequence:", err);
    }
}

async function triggerUtility(action) {
    let body = { action };
    if (action === 'announce') {
        const text = prompt("Write Global Broadcast Payload:");
        if (!text) return;
        body.announcement = text;
    }

    if (!confirm(`Warning: Are you sure you want to execute [${action}]?`)) return;

    try {
        const res = await fetch('/api/control', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }

        const data = await res.json();
        alert(data.message || data.error);
        if (action === 'shutdown') window.location.href = '/';
    } catch {
        alert("Utility pipeline response error.");
    }
}

async function fetchLogs() {
    try {
        const res = await fetch('/api/logs');
        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }
        if (!res.ok) return;

        const logs = await res.json();
        if (!Array.isArray(logs)) return;

        // DEDICATED SYSTEM LOG CONTAINER (#terminal-logs)
        const logsDiv = document.getElementById('terminal-logs');
        if (!logsDiv) return;

        const wasAtBottom = logsDiv.scrollHeight - logsDiv.clientHeight <= logsDiv.scrollTop + 20;
        
        logsDiv.innerHTML = logs.map(line => `<div>${escapeHTML(line)}</div>`).join('');
        
        if (wasAtBottom) {
            logsDiv.scrollTop = logsDiv.scrollHeight;
        }
    } catch {
        // Silent catch for background polling
    }
}

function appendConsole(text) {
    const consoleDiv = document.getElementById('terminal-console');
    if (!consoleDiv) return;
    consoleDiv.innerHTML += `<div>[${new Date().toLocaleTimeString()}]: ${escapeHTML(text)}</div>`;
    consoleDiv.scrollTop = consoleDiv.scrollHeight;
}

async function logout() {
    stopAllIntervals();
    await fetch('/api/logout', { method: 'POST' });
    window.location.href = '/';
}

document.addEventListener('DOMContentLoaded', () => {
    initDashboard();
    statsInterval = setInterval(initDashboard, 10000);
    logsInterval = setInterval(fetchLogs, 5000);

    const payloadInput = document.getElementById('message-payload');
    const sendButton = document.getElementById('send-dispatch-btn');
    const fileInput = document.getElementById('attachment-file-input');

    if (fileInput) {
        fileInput.addEventListener('change', handleFileSelection);
    }

    if (payloadInput && sendButton) {
        payloadInput.addEventListener('input', checkInputState);
        payloadInput.addEventListener('change', checkInputState);
        payloadInput.addEventListener('keyup', checkInputState);

        payloadInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!sendButton.disabled) {
                    transmitPayload();
                }
            }
        });
    }
});

let aiAutomationActive = true;

async function toggleAiAutomation() {
    aiAutomationActive = !aiAutomationActive;
    try {
        const res = await fetch('/api/control/ai-toggle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: aiAutomationActive })
        });
        const data = await res.json();
        
        const btn = document.getElementById('ai-toggle-btn');
        if (data.active) {
            btn.classList.replace('btn-dark', 'btn-success');
            btn.innerText = "🤖 AI Automation: ON";
        } else {
            btn.classList.replace('btn-success', 'btn-dark');
            btn.innerText = "🤖 AI Automation: OFF";
        }
    } catch (err) {
        console.error("Failed to link state toggles to gateway stream:", err);
        alert("API connection error while syncing AI matrix.");
    }
}

// Dedicated helper to append command logs without touching system logs
function appendTerminalConsole(text, type = 'res') {
    const consoleDiv = document.getElementById('terminal-console');
    if (!consoleDiv) return;

    const line = document.createElement('div');
    line.className = `terminal-line terminal-${type}`;
    line.textContent = text;
    
    consoleDiv.appendChild(line);
    consoleDiv.scrollTop = consoleDiv.scrollHeight;
}

async function sendTerminalCommand() {
    const input = document.getElementById('terminal-input');
    if (!input) return;

    const command = input.value.trim();
    if (!command) return;

    // 1. Instantly log user command to the Terminal Output area
    appendTerminalConsole(`$ ${command}`, 'cmd');
    input.value = '';

    try {
        const res = await fetch('/api/control/execute-command', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                command: command,
                contextId: typeof currentTargetId !== 'undefined' ? currentTargetId : null
            })
        });

        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }

        const data = await res.json();

        // 2. Output the command response specifically to #terminal-console
        if (data.log) {
            if (data.log === "CLEAR_CONSOLE") {
                const consoleDiv = document.getElementById('terminal-console');
                if (consoleDiv) consoleDiv.innerHTML = '';
            } else {
                appendTerminalConsole(data.log, 'res');
            }
        } else if (data.error) {
            appendTerminalConsole(`❌ [ERROR]: ${data.error}`, 'err');
        }
    } catch (err) {
        appendTerminalConsole(`❌ [NETWORK ERROR]: Failed to execute command.`, 'err');
        console.error("Terminal execution failure:", err);
    }
}

function handleTerminalKey(event) {
    if (event.key === 'Enter') {
        event.preventDefault();
        sendTerminalCommand();
    }
}

function toggleMainInputPicker(event) {
    if (event) event.preventDefault();
    const container = document.getElementById('main-chat-picker-container');
    if (!container) return;

    if (container.classList.contains('d-none')) {
        container.classList.remove('d-none');
        renderMainPickers(); 
    } else {
        container.classList.add('d-none');
    }
}

function renderMainPickers() {
    const emojiList = document.getElementById('picker-emojis-list');
    const stickerList = document.getElementById('picker-stickers-list');

    if (emojiList) {
        if (!window.botCustomEmojis || window.botCustomEmojis.length === 0) {
            emojiList.innerHTML = '<span class="text-muted small p-2">No custom emojis found for this bot profile.</span>';
        } else {
            emojiList.innerHTML = window.botCustomEmojis.map(emoji => {
                const emojiMarkup = emoji.animated ? `<a:${emoji.name}:${emoji.id}>` : `<:${emoji.name}:${emoji.id}>`;
                return `
                    <img src="${emoji.url}" alt="${escapeHTML(emoji.name)}" title=":${escapeHTML(emoji.name)}:" class="picker-emoji-item" style="width: 28px; height: 28px; cursor: pointer; object-fit: contain;" onclick="insertEmojiToPayload('${emojiMarkup}')">
                `;
            }).join('');
        }
    }

    if (stickerList) {
        if (!window.botCustomStickers || window.botCustomStickers.length === 0) {
            stickerList.innerHTML = '<span class="text-muted small p-2">No custom stickers available.</span>';
        } else {
            const stickersHtml = window.botCustomStickers.map(sticker => {
                const stickerUrl = getStickerUrl(sticker);
                return `
                    <div class="sticker-item-card p-2 text-center d-flex flex-column align-items-center justify-content-center" 
                         style="cursor: pointer; border: 1px solid #383a40; border-radius: 8px; background: rgba(255,255,255,0.02); width: 85px; height: 95px; transition: background 0.2s;"
                         onmouseover="this.style.background='rgba(255,255,255,0.08)'"
                         onmouseout="this.style.background='rgba(255,255,255,0.02)'"
                         onclick="sendStickerDirect('${sticker.id}')">
                        <img src="${stickerUrl}" 
                             alt="${escapeHTML(sticker.name)}" 
                             onerror="this.onerror=null; this.src='https://cdn.discordapp.com/embed/avatars/0.png';"
                             style="width: 55px; height: 55px; object-fit: contain;">
                        <div class="small text-muted text-truncate w-100 mt-1" style="font-size: 0.7rem;" title="${escapeHTML(sticker.name)}">${escapeHTML(sticker.name)}</div>
                    </div>
                `;
            }).join('');

            // Wrapped in a flex grid container with wrapping enabled
            stickerList.innerHTML = `<div class="d-flex flex-wrap gap-2 p-1">${stickersHtml}</div>`;
        }
    }
}

function insertEmojiToPayload(emojiMarkup) {
    const payloadInput = document.getElementById('message-payload');
    if (payloadInput) {
        payloadInput.value += emojiMarkup + ' ';
        checkInputState();
        payloadInput.focus();
    }
}

async function sendStickerDirect(stickerId) {
    if (!currentTargetId) return alert("Select a channel target first.");
    try {
        const res = await fetch('/api/sticker/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channelId: currentTargetId, stickerId })
        });

        if (res.status === 401) {
            stopAllIntervals();
            window.location.href = '/';
            return;
        }

        const data = await res.json();
        if (data.success) {
            const container = document.getElementById('main-chat-picker-container');
            if (container) container.classList.add('d-none');
            loadMessages();
        } else {
            alert(`Failed to send sticker: ${data.error || 'Unknown error'}`);
        }
    } catch (err) {
        console.error("Sticker send error:", err);
    }
}