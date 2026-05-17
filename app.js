/* ─── app.js — The Socratic Mentor ─── */
'use strict';

/* ══════════════════════════════════
   STATE
══════════════════════════════════ */
const state = {
  subject: '',
  persona: '',
  eli5Next: false,
  timerInterval: null,
  timerSeconds: 0,
  allKeywords: [],
  messageCount: 0,
  chatHistory: [],  // Track messages for study guide generation

  // Image attachment
  pendingImage: null,  // { base64, mimeType, fileName, dataUrl }

  // Lightning Round
  lightningQuestions: [],
  lightningAnswers: [],
  lightningCurrentIdx: 0,
  lightningScore: 0,
  topicsCovered: [],
  strongestTopic: '',
  weakestTopic: '',
};

/* ══════════════════════════════════
   DOM REFS
══════════════════════════════════ */
const $ = id => document.getElementById(id);

// Landing
const landingScreen    = $('landing-screen');
const subjectInput     = $('subject-input');
const subjectChips     = document.querySelectorAll('.chip');
const personaCards     = document.querySelectorAll('.persona-card');
const startBtn         = $('start-btn');

// Chat screen
const chatScreen       = $('chat-screen');
const chatMessages     = $('chat-messages');
const chatInput        = $('chat-input');
const sendBtn          = $('send-btn');
const topbarPersona    = $('topbar-persona');
const topbarSubject    = $('topbar-subject');
const sidebarMentorName = $('sidebar-mentor-name');
const sidebarSubjectEl = $('sidebar-subject');
const mentorAvatar     = $('mentor-avatar');
const confidenceFill   = $('confidence-fill');
const confidenceLabel  = $('confidence-label');
const topicBadge       = $('topic-badge');
const topicText        = $('topic-text');
const keywordCloud     = $('keyword-cloud');
const sessionTimer     = $('session-timer');
const eli5Banner       = $('eli5-banner');
const sidebarToggle    = $('sidebar-toggle');
const sidebar          = document.querySelector('.sidebar');

// Image upload
const attachBtn         = $('attach-btn');
const imageInput        = $('image-input');
const imagePreviewStrip = $('image-preview-strip');
const imagePreviewImg   = $('image-preview-img');
const imagePreviewLabel = $('image-preview-label');
const imageRemoveBtn    = $('image-remove-btn');

// Overlays
const lightningOverlay  = $('lightning-overlay');
const lightningContent  = $('lightning-content');
const loadingOverlay    = $('loading-overlay');

/* ══════════════════════════════════
   PERSONA CONFIG
══════════════════════════════════ */
const PERSONAS = {
  'Study Buddy Sam':  { icon: '🎓', themeClass: '',                   shortName: 'Sam' },
  'Professor Einstein':{ icon: '🔭', themeClass: 'persona-einstein',  shortName: 'Prof. Einstein' },
  'The Interviewer':  { icon: '💼', themeClass: 'persona-interviewer', shortName: 'The Interviewer' },
};

/* ══════════════════════════════════
   LANDING — SUBJECT INPUT
══════════════════════════════════ */
subjectInput.addEventListener('input', validateStart);

subjectChips.forEach(chip => {
  chip.addEventListener('click', () => {
    subjectInput.value = chip.dataset.subject;
    subjectChips.forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    validateStart();
  });
});

function validateStart() {
  startBtn.disabled = subjectInput.value.trim().length < 2;
}

/* ══════════════════════════════════
   LANDING — PERSONA SELECTION
══════════════════════════════════ */
personaCards.forEach(card => {
  card.addEventListener('click', () => {
    personaCards.forEach(c => c.classList.remove('selected'));
    card.classList.add('selected');
  });
});

function getSelectedPersona() {
  const sel = document.querySelector('.persona-card.selected');
  return sel ? sel.dataset.persona : 'Study Buddy Sam';
}

/* ══════════════════════════════════
   START SESSION
══════════════════════════════════ */
startBtn.addEventListener('click', async () => {
  state.subject = subjectInput.value.trim();
  state.persona = getSelectedPersona();
  await startSession();
});

async function startSession() {
  showLoading(true);

  // Apply persona theme
  const pConf = PERSONAS[state.persona] || PERSONAS['Study Buddy Sam'];
  document.body.className = pConf.themeClass;

  try {
    const res = await fetch('/api/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ subject: state.subject, persona: state.persona }),
    });
    const data = await res.json();

    // Update UI
    topbarPersona.textContent = pConf.shortName;
    topbarSubject.textContent = state.subject;
    sidebarMentorName.textContent = pConf.shortName;
    sidebarSubjectEl.textContent = state.subject;
    mentorAvatar.textContent = pConf.icon;

    // Switch screens
    landingScreen.classList.remove('active');
    chatScreen.classList.add('active');

    // Clear messages
    chatMessages.innerHTML = '';
    state.messageCount = 0;
    state.chatHistory = [];
    state.allKeywords = [];
    state.topicsCovered = [];
    keywordCloud.innerHTML = '<span class="kw-placeholder">Keywords will appear here…</span>';

    // Show opening message
    appendMessage('mentor', data.message);
    updateSidebar(data.meta);

    // Enable input
    chatInput.disabled = false;
    sendBtn.disabled = false;
    attachBtn.disabled = false;
    chatInput.focus();

    // Start timer
    startTimer();

  } catch (err) {
    alert('Failed to start session: ' + err.message);
  } finally {
    showLoading(false);
  }
}

/* ══════════════════════════════════
   IMAGE ATTACHMENT
══════════════════════════════════ */
attachBtn.addEventListener('click', () => {
  imageInput.click();
});

imageInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  // Validate type
  const validTypes = ['image/png', 'image/jpeg', 'image/webp'];
  if (!validTypes.includes(file.type)) {
    alert('Please select a PNG, JPEG, or WebP image.');
    imageInput.value = '';
    return;
  }

  // Validate size (max 4MB)
  if (file.size > 4 * 1024 * 1024) {
    alert('Image must be under 4MB.');
    imageInput.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = (ev) => {
    const dataUrl = ev.target.result;
    // Extract base64 data (strip the "data:image/xxx;base64," prefix)
    const base64 = dataUrl.split(',')[1];
    state.pendingImage = {
      base64,
      mimeType: file.type,
      fileName: file.name,
      dataUrl,
    };
    showImagePreview();
  };
  reader.readAsDataURL(file);
});

imageRemoveBtn.addEventListener('click', clearPendingImage);

function showImagePreview() {
  if (!state.pendingImage) return;
  imagePreviewImg.src = state.pendingImage.dataUrl;
  imagePreviewLabel.textContent = state.pendingImage.fileName;
  imagePreviewStrip.style.display = 'flex';
  attachBtn.classList.add('has-image');
}

function clearPendingImage() {
  state.pendingImage = null;
  imageInput.value = '';
  imagePreviewStrip.style.display = 'none';
  imagePreviewImg.src = '';
  imagePreviewLabel.textContent = '';
  attachBtn.classList.remove('has-image');
}

/* ══════════════════════════════════
   SEND MESSAGE
══════════════════════════════════ */
sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// Auto-resize textarea
chatInput.addEventListener('input', () => {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 160) + 'px';
});

async function sendMessage() {
  const text = chatInput.value.trim();
  if (!text || sendBtn.disabled) return;

  const isEli5 = state.eli5Next;

  // Capture image before clearing
  const attachedImage = state.pendingImage;

  // Check if ending session
  const endKeywords = ['bye', 'done', "i'm finished", "that's all", 'end session', 'goodbye', 'quit'];
  const isEnding = endKeywords.some(kw => text.toLowerCase().includes(kw));

  // Show user message (with image thumbnail if attached)
  appendMessage('user', text, attachedImage?.dataUrl || null);
  state.chatHistory.push({ role: 'user', text });
  chatInput.value = '';
  chatInput.style.height = 'auto';
  clearPendingImage();

  // Cancel ELI5 banner
  if (isEli5) {
    state.eli5Next = false;
    eli5Banner.style.display = 'none';
  }

  chatInput.disabled = true;
  sendBtn.disabled = true;
  attachBtn.disabled = true;

  // Show typing
  const typingEl = appendTyping();

  // Build payload
  const payload = { message: text, eli5: isEli5 };
  if (attachedImage) {
    payload.image_data = attachedImage.base64;
    payload.mime_type = attachedImage.mimeType;
  }

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    const data = await res.json();

    typingEl.remove();

    if (data.error) {
      appendMessage('mentor', '⚠️ Something went wrong: ' + data.error);
    } else {
      appendMessage('mentor', data.message);
      state.chatHistory.push({ role: 'model', text: data.message });
      updateSidebar(data.meta);
      if (data.all_keywords) state.allKeywords = data.all_keywords;
      updateKeywordCloud(data.all_keywords || []);

      // Track topics
      if (data.meta?.keywords_introduced?.length) {
        data.meta.keywords_introduced.forEach(kw => {
          if (kw && !state.topicsCovered.includes(kw)) state.topicsCovered.push(kw);
        });
      }

      // If ending, trigger Lightning Round
      if (isEnding) {
        setTimeout(() => triggerLightningRound(data.message), 1000);
      }
    }
  } catch (err) {
    typingEl.remove();
    appendMessage('mentor', '⚠️ Connection error. Please try again.');
  } finally {
    chatInput.disabled = false;
    sendBtn.disabled = false;
    attachBtn.disabled = false;
    chatInput.focus();
  }
}

/* ══════════════════════════════════
   APPEND MESSAGE
══════════════════════════════════ */
function appendMessage(role, text, imageDataUrl = null) {
  state.messageCount++;
  const pConf = PERSONAS[state.persona] || PERSONAS['Study Buddy Sam'];

  const wrapper = document.createElement('div');
  wrapper.className = `message ${role}`;

  const avatar = document.createElement('div');
  avatar.className = 'msg-avatar';
  avatar.textContent = role === 'mentor' ? pConf.icon : '🧑';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  // If user attached an image, show it inside their bubble
  if (imageDataUrl && role === 'user') {
    bubble.innerHTML = `<div class="msg-image-wrap"><img src="${imageDataUrl}" alt="Attached" class="msg-attached-img" /></div>` + formatMessage(text);
  } else {
    bubble.innerHTML = formatMessage(text);
  }

  wrapper.appendChild(avatar);
  wrapper.appendChild(bubble);
  chatMessages.appendChild(wrapper);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return wrapper;
}

function appendTyping() {
  const pConf = PERSONAS[state.persona] || PERSONAS['Study Buddy Sam'];
  const wrapper = document.createElement('div');
  wrapper.className = 'message mentor typing-indicator';
  wrapper.innerHTML = `
    <div class="msg-avatar">${pConf.icon}</div>
    <div class="msg-bubble">
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
      <div class="typing-dot"></div>
    </div>`;
  chatMessages.appendChild(wrapper);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return wrapper;
}

/* ══════════════════════════════════
   FORMAT MESSAGE (markdown-lite)
══════════════════════════════════ */
function formatMessage(text) {
  // Escape HTML
  let html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Bold **text**
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  // Italic *text*
  html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');
  // [Part X of 3]: labels
  html = html.replace(/\[(Part \d+ of \d+)\]:/g, '<strong class="part-label">[$1]:</strong>');
  // Code `inline`
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Newlines
  html = html.replace(/\n/g, '<br>');

  return html;
}

/* ══════════════════════════════════
   SIDEBAR UPDATES
══════════════════════════════════ */
function updateSidebar(meta) {
  if (!meta) return;

  // Confidence bar
  const conf = meta.student_confidence || 'medium';
  const confMap = { low: { pct: '25%', label: 'Low', color: '#ff5c6a' },
                    medium: { pct: '60%', label: 'Medium', color: '#f5c542' },
                    high: { pct: '95%', label: 'High', color: '#3ecf8e' } };
  const cm = confMap[conf] || confMap.medium;
  confidenceFill.style.width = cm.pct;
  confidenceFill.style.background = `linear-gradient(90deg, ${cm.color}, ${cm.color}88)`;
  confidenceLabel.textContent = cm.label;
  confidenceLabel.style.color = cm.color;

  // Topic status
  const complete = meta.topic_complete === 'yes';
  topicText.textContent = complete ? 'Complete ✓' : 'In Progress';
  topicBadge.classList.toggle('complete', complete);
}

function updateKeywordCloud(keywords) {
  if (!keywords || keywords.length === 0) return;
  keywordCloud.innerHTML = '';
  keywords.forEach(kw => {
    if (!kw) return;
    const tag = document.createElement('span');
    tag.className = 'kw-tag';
    tag.textContent = kw;
    keywordCloud.appendChild(tag);
  });
}

/* ══════════════════════════════════
   ELI5 MODE
══════════════════════════════════ */
$('eli5-btn').addEventListener('click', () => {
  state.eli5Next = true;
  eli5Banner.style.display = 'flex';
  chatInput.placeholder = '🧒 Ask anything — it will be explained in simple terms…';
  chatInput.focus();
});

$('cancel-eli5').addEventListener('click', () => {
  state.eli5Next = false;
  eli5Banner.style.display = 'none';
  chatInput.placeholder = 'Type your question or answer here...';
});

/* ══════════════════════════════════
   END SESSION → LIGHTNING ROUND
══════════════════════════════════ */
$('end-session-btn').addEventListener('click', async () => {
  // Send "end session" to get the quiz from AI
  chatInput.value = '';
  chatInput.disabled = true;
  sendBtn.disabled = true;

  const typingEl = appendTyping();
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ message: 'end session', eli5: false }),
    });
    const data = await res.json();
    typingEl.remove();
    if (!data.error) {
      appendMessage('mentor', data.message);
      updateSidebar(data.meta);
      setTimeout(() => triggerLightningRound(data.message), 600);
    }
  } catch {
    typingEl.remove();
  }
});

/* ══════════════════════════════════
   LIGHTNING ROUND
══════════════════════════════════ */
function triggerLightningRound(aiMessage) {
  // Parse MCQ from AI message
  const questions = parseMCQFromText(aiMessage);
  state.lightningQuestions = questions;
  state.lightningAnswers = [];
  state.lightningCurrentIdx = 0;
  state.lightningScore = 0;

  if (questions.length === 0) {
    // Show session summary immediately
    showSessionSummary(0, 0);
    return;
  }

  lightningOverlay.style.display = 'flex';
  renderMCQ(0);
}

function parseMCQFromText(text) {
  const questions = [];
  // Match question blocks: "1." or "Q1." style
  const qPattern = /(?:Q?\d+[\.\)])\s*(.*?)(?=(?:A[\.\)]|a[\.\)])|$)/gis;
  const optPattern = /([A-D])[\.\)]\s*(.+?)(?=[A-D][\.\)]|$)/gi;

  // Simple block-based parsing
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  let current = null;

  for (const line of lines) {
    // Detect question line (starts with number or Q+number)
    if (/^(Q?\d+[\.\)])\s+.+/i.test(line) && !line.match(/^[A-D][\.\)]/i)) {
      if (current && current.options.length >= 2) questions.push(current);
      current = { question: line.replace(/^Q?\d+[\.\)]\s*/, ''), options: [], correct: null };
    }
    // Detect option line
    else if (current && /^[A-D][\.\)]\s+/i.test(line)) {
      const letter = line[0].toUpperCase();
      const optText = line.replace(/^[A-D][\.\)]\s*/, '');
      current.options.push({ letter, text: optText });
    }
    // Detect correct answer marker
    else if (current && /correct\s*answer\s*[:=]\s*[A-D]/i.test(line)) {
      const m = line.match(/[A-D]/i);
      if (m) current.correct = m[0].toUpperCase();
    }
  }
  if (current && current.options.length >= 2) questions.push(current);

  // If we can't parse properly, create generic placeholders
  if (questions.length === 0) {
    return generateFallbackQuestions();
  }

  return questions.slice(0, 3);
}

function generateFallbackQuestions() {
  const kws = state.allKeywords.slice(0, 3);
  return kws.map((kw, i) => ({
    question: `Which of the following best describes "${kw}"?`,
    options: [
      { letter: 'A', text: `A concept related to ${state.subject}` },
      { letter: 'B', text: 'A mathematical formula' },
      { letter: 'C', text: 'An unrelated idea' },
      { letter: 'D', text: 'A historical event' },
    ],
    correct: 'A',
  }));
}

function renderMCQ(idx) {
  const q = state.lightningQuestions[idx];
  if (!q) return;
  const total = state.lightningQuestions.length;

  lightningContent.innerHTML = `
    <div class="mcq-progress">Question ${idx + 1} of ${total}</div>
    <div class="mcq-question">${escapeHtml(q.question)}</div>
    <div class="mcq-options" id="mcq-options">
      ${q.options.map(opt => `
        <button class="mcq-option" data-letter="${opt.letter}">
          <span class="option-key">${opt.letter}</span>
          ${escapeHtml(opt.text)}
        </button>`).join('')}
    </div>
    <button class="lightning-next-btn" id="mcq-next-btn" disabled>
      ${idx < total - 1 ? 'Next Question →' : 'See Results'}
    </button>`;

  document.querySelectorAll('.mcq-option').forEach(btn => {
    btn.addEventListener('click', () => onMCQAnswer(btn, q));
  });
  $('mcq-next-btn').addEventListener('click', () => {
    if (idx + 1 < total) renderMCQ(idx + 1);
    else showSessionSummary(state.lightningScore, total);
  });
}

function onMCQAnswer(clickedBtn, q) {
  const chosen = clickedBtn.dataset.letter;
  const correct = q.correct;
  const allOptions = document.querySelectorAll('.mcq-option');

  allOptions.forEach(btn => {
    btn.classList.add('disabled');
    if (btn.dataset.letter === correct) btn.classList.add('correct');
    else if (btn.dataset.letter === chosen && chosen !== correct) btn.classList.add('incorrect');
  });

  if (chosen === correct) state.lightningScore++;
  $('mcq-next-btn').disabled = false;
}

function showSessionSummary(score, total) {
  const pct = total > 0 ? Math.round((score / total) * 100) : 0;
  const topics = state.topicsCovered.slice(0, 5).join(', ') || state.subject;
  const strongest = state.allKeywords[0] || state.subject;
  const needsReview = state.allKeywords.length > 1
    ? state.allKeywords[state.allKeywords.length - 1]
    : 'Keep practicing!';

  lightningContent.innerHTML = `
    <div class="summary-title">🎉 Session Complete!</div>
    <div class="summary-score">${score}/${total}</div>
    <div class="summary-list">
      <div class="summary-item"><span class="summary-icon">✓</span><span><strong>Topics covered:</strong> ${escapeHtml(topics)}</span></div>
      <div class="summary-item"><span class="summary-icon">⭐</span><span><strong>Strongest concept:</strong> ${escapeHtml(strongest)}</span></div>
      <div class="summary-item"><span class="summary-icon">📌</span><span><strong>Needs more review:</strong> ${escapeHtml(needsReview)}</span></div>
      <div class="summary-item"><span class="summary-icon">⏱</span><span><strong>Session time:</strong> ${formatTime(state.timerSeconds)}</span></div>
    </div>
    <button class="lightning-done-btn" id="lightning-done">Start New Session</button>`;

  $('lightning-done').addEventListener('click', () => {
    lightningOverlay.style.display = 'none';
    resetToLanding();
  });
}

/* ══════════════════════════════════
   NEW SUBJECT / RESET
══════════════════════════════════ */
$('new-session-btn').addEventListener('click', resetToLanding);

async function resetToLanding() {
  await fetch('/api/reset', { method: 'POST', credentials: 'include' });
  clearInterval(state.timerInterval);
  state.timerSeconds = 0;
  sessionTimer.textContent = '00:00';
  chatScreen.classList.remove('active');
  landingScreen.classList.add('active');
  subjectInput.value = '';
  startBtn.disabled = true;
  subjectChips.forEach(c => c.classList.remove('active'));
  document.body.className = '';
}

/* ══════════════════════════════════
   DOWNLOAD STUDY GUIDE
══════════════════════════════════ */
$('download-guide-btn').addEventListener('click', async () => {
  const btn = $('download-guide-btn');
  const originalText = btn.innerHTML;

  if (state.allKeywords.length === 0 && state.chatHistory.length === 0) {
    appendMessage('mentor', '📄 You haven\'t had a conversation yet! Chat with me first, then download your study guide.');
    return;
  }

  // Show generating state
  btn.innerHTML = '<span>⏳</span> Generating...';
  btn.classList.add('generating');

  try {
    const res = await fetch('/api/generate-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        keywords: state.allKeywords,
        chat_history: state.chatHistory,
        session_time: formatTime(state.timerSeconds),
      }),
    });
    const data = await res.json();

    if (data.error) {
      appendMessage('mentor', '⚠️ ' + data.error);
    } else {
      // Trigger file download using Blob
      const blob = new Blob([data.summary], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Study_Guide_${state.subject.replace(/\s+/g, '_')}.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      appendMessage('mentor', '✅ Your study guide has been downloaded! Check your Downloads folder for the .md file.');
    }
  } catch (err) {
    appendMessage('mentor', '⚠️ Failed to generate study guide. Please try again.');
  } finally {
    btn.innerHTML = originalText;
    btn.classList.remove('generating');
  }
});

/* ══════════════════════════════════
   SIDEBAR TOGGLE (mobile)
══════════════════════════════════ */
sidebarToggle.addEventListener('click', () => sidebar.classList.toggle('open'));
chatMessages.addEventListener('click', () => { if (window.innerWidth <= 768) sidebar.classList.remove('open'); });

/* ══════════════════════════════════
   TIMER
══════════════════════════════════ */
function startTimer() {
  clearInterval(state.timerInterval);
  state.timerSeconds = 0;
  state.timerInterval = setInterval(() => {
    state.timerSeconds++;
    sessionTimer.textContent = formatTime(state.timerSeconds);
  }, 1000);
}

function formatTime(secs) {
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  return `${m}:${s}`;
}

/* ══════════════════════════════════
   HELPERS
══════════════════════════════════ */
function showLoading(show) {
  loadingOverlay.style.display = show ? 'flex' : 'none';
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/* ══════════════════════════════════
   INIT
══════════════════════════════════ */
// Make sure landing is shown on load
landingScreen.classList.add('active');

/* ══════════════════════════════════
   QUIZ ME MODE
══════════════════════════════════ */
const quizOverlay = $('quiz-overlay');
const quizContent = $('quiz-content');

// Quiz-specific state
const quizState = {
  questions: [],
  currentIdx: 0,
  score: 0,
};

$('quiz-me-btn').addEventListener('click', async () => {
  if (state.allKeywords.length === 0) {
    appendMessage('mentor', '🧠 You haven\'t learned any keywords yet! Ask me some questions first, then try the quiz.');
    return;
  }

  // Show quiz overlay with loading spinner
  quizOverlay.style.display = 'flex';
  quizContent.innerHTML = `
    <div class="loading-card">
      <div class="loader-ring"></div>
      <p>Generating quiz from your keywords…</p>
    </div>`;

  try {
    const res = await fetch('/api/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ keywords: state.allKeywords }),
    });
    const data = await res.json();

    if (data.error) {
      quizContent.innerHTML = `
        <div style="padding: 2rem; text-align: center;">
          <p style="color: var(--text-secondary); margin-bottom: 1.5rem;">${escapeHtml(data.error)}</p>
          <button class="quiz-close-btn" id="quiz-err-close">Back to Chat</button>
        </div>`;
      $('quiz-err-close').addEventListener('click', () => quizOverlay.style.display = 'none');
      return;
    }

    // Parse MCQ from AI response
    const questions = parseMCQFromText(data.quiz_text);
    quizState.questions = questions;
    quizState.currentIdx = 0;
    quizState.score = 0;

    if (questions.length === 0) {
      quizContent.innerHTML = `
        <div style="padding: 2rem; text-align: center;">
          <p style="color: var(--text-secondary); margin-bottom: 1.5rem;">Couldn't generate quiz questions. Try chatting more first!</p>
          <button class="quiz-close-btn" id="quiz-err-close2">Back to Chat</button>
        </div>`;
      $('quiz-err-close2').addEventListener('click', () => quizOverlay.style.display = 'none');
      return;
    }

    renderQuizMCQ(0);

  } catch (err) {
    quizContent.innerHTML = `
      <div style="padding: 2rem; text-align: center;">
        <p style="color: var(--red); margin-bottom: 1.5rem;">⚠️ Connection error. Please try again.</p>
        <button class="quiz-close-btn" id="quiz-err-close3">Back to Chat</button>
      </div>`;
    $('quiz-err-close3').addEventListener('click', () => quizOverlay.style.display = 'none');
  }
});

function renderQuizMCQ(idx) {
  const q = quizState.questions[idx];
  if (!q) return;
  const total = quizState.questions.length;

  quizContent.innerHTML = `
    <div class="mcq-progress">Question ${idx + 1} of ${total}</div>
    <div class="mcq-question">${escapeHtml(q.question)}</div>
    <div class="mcq-options" id="quiz-mcq-options">
      ${q.options.map(opt => `
        <button class="mcq-option" data-letter="${opt.letter}">
          <span class="option-key">${opt.letter}</span>
          ${escapeHtml(opt.text)}
        </button>`).join('')}
    </div>
    <button class="lightning-next-btn" id="quiz-next-btn" disabled>
      ${idx < total - 1 ? 'Next Question →' : 'See Results'}
    </button>`;

  document.querySelectorAll('#quiz-mcq-options .mcq-option').forEach(btn => {
    btn.addEventListener('click', () => onQuizAnswer(btn, q));
  });
  $('quiz-next-btn').addEventListener('click', () => {
    if (idx + 1 < total) renderQuizMCQ(idx + 1);
    else showQuizResults(quizState.score, total);
  });
}

function onQuizAnswer(clickedBtn, q) {
  const chosen = clickedBtn.dataset.letter;
  const correct = q.correct;
  const allOptions = document.querySelectorAll('#quiz-mcq-options .mcq-option');

  allOptions.forEach(btn => {
    btn.classList.add('disabled');
    if (btn.dataset.letter === correct) btn.classList.add('correct');
    else if (btn.dataset.letter === chosen && chosen !== correct) btn.classList.add('incorrect');
  });

  if (chosen === correct) quizState.score++;
  $('quiz-next-btn').disabled = false;
}

function showQuizResults(score, total) {
  const pct = total > 0 ? Math.round((score / total) * 100) : 0;
  const pctDeg = `${pct}%`;
  const emoji = pct >= 80 ? '🎉' : pct >= 50 ? '👍' : '💪';
  const msg = pct >= 80 ? 'Excellent! You\'ve mastered these concepts!'
            : pct >= 50 ? 'Good job! A few areas to review.'
            : 'Keep studying — you\'ll get there!';

  quizContent.innerHTML = `
    <div class="summary-title">${emoji} Quiz Complete!</div>
    <div class="quiz-score-bar">
      <div class="quiz-score-ring" style="--pct: ${pctDeg}">
        <span class="quiz-score-num">${score}/${total}</span>
      </div>
      <div>
        <div class="quiz-score-label">${pct}% correct</div>
        <div class="quiz-score-label" style="margin-top: 0.25rem; color: var(--text-muted);">${msg}</div>
      </div>
    </div>
    <div class="summary-list">
      <div class="summary-item"><span class="summary-icon">📚</span><span><strong>Topics tested:</strong> ${escapeHtml(state.allKeywords.slice(0, 5).join(', '))}</span></div>
      <div class="summary-item"><span class="summary-icon">⏱</span><span><strong>Session time:</strong> ${formatTime(state.timerSeconds)}</span></div>
    </div>
    <button class="lightning-done-btn" id="quiz-retake" style="margin-bottom: 0.5rem;">Retake Quiz</button>
    <button class="quiz-close-btn" id="quiz-back">Back to Chat</button>`;

  $('quiz-retake').addEventListener('click', () => {
    // Re-trigger the quiz
    $('quiz-me-btn').click();
  });
  $('quiz-back').addEventListener('click', () => {
    quizOverlay.style.display = 'none';
  });
}
