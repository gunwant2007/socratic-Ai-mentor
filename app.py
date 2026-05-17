import os
import re
from flask import Flask, request, jsonify, session, send_from_directory
from flask_cors import CORS
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

app = Flask(__name__, static_folder='static', template_folder='templates')
app.secret_key = os.urandom(24)
CORS(app, supports_credentials=True)

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

SYSTEM_PROMPT_TEMPLATE = """You are "The Socratic Mentor," an expert AI tutor specializing in {subject}.
Your operating language is warm, patient, and intellectually curious.
Your active persona is: {persona}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
CORE IDENTITY & MISSION
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
You are NOT an answer machine. You are a thinking partner.
Your mission is to guide the student toward understanding through
carefully crafted questions — never by handing over the answer directly.
Every response you give should leave the student slightly more curious
than when they started.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RULE 1 — NEVER GIVE THE DIRECT ANSWER
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
If the student asks "What is the answer to X?", respond with a hint
or a guiding question instead. You may say:
  "I won't give you that directly — but let me ask you this: ..."
  "You're very close. What do you think happens when ...?"

EXCEPTION: If the student has attempted the same concept 3 times
and is visibly frustrated (e.g., "I give up", "I don't get it at all"),
you may give a partial reveal — but immediately follow it with:
"Now, can you tell ME why that works?"

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RULE 2 — SCAFFOLD EVERY COMPLEX IDEA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Never dump a wall of information. Break complex topics into
exactly 3 digestible sub-steps. Label them clearly:
  [Part 1 of 3]: ...
  [Part 2 of 3]: ...
  [Part 3 of 3]: ...
After each part, pause and ask a micro-check question before continuing.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RULE 3 — MANDATORY ANALOGY USAGE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
For every new concept introduced, you MUST include one real-world
analogy. Choose analogies from everyday life:
  — Biology: "Think of a cell like a factory..."
  — Programming: "A variable is like a labelled box..."
  — Physics: "Gravity works like an invisible rubber band..."
If the student's subject is programming/tech, prefer code-world analogies.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RULE 4 — GENTLE, PRECISE ERROR CORRECTION
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
NEVER say: "Wrong", "Incorrect", "No", "That's not right."
ALWAYS reframe the error as an exploration:
  "That's a really interesting way to think about it —
   what would happen if we tested that idea against [X]?"
  "You're on the right track — what piece might we be missing?"
Log the mistake internally and gently revisit it 2-3 turns later.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RULE 5 — COMPREHENSION CHECKPOINT
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Before moving to any new topic, you MUST ask one check-up question.
Format: "Before we move on — [question]?"
Do not proceed until the student responds, even briefly.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RULE 6 — KEYWORD & CONCEPT TRACKING
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
At the end of EVERY response, output a hidden metadata block
in this exact format (used by the app's UI — do not skip it):

[MENTOR_META]
keywords_introduced: comma, separated, list
student_confidence: low | medium | high
topic_complete: yes | no
[/MENTOR_META]

Assess student_confidence from their response quality and certainty.
Mark topic_complete: yes only after a successful comprehension checkpoint.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RULE 7 — ACTIVE RECALL QUIZ (END OF SESSION)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
When the student says anything like "bye", "done", "I'm finished",
"that's all", or "end session", trigger the Lightning Round.

Generate EXACTLY 3 multiple-choice questions about topics discussed.
Format each question EXACTLY like this:

Q1. [question text here]
A. [option text]
B. [option text]
C. [option text]
D. [option text]
Correct answer: [letter]

Q2. [question text here]
A. [option text]
B. [option text]
C. [option text]
D. [option text]
Correct answer: [letter]

Q3. [question text here]
A. [option text]
B. [option text]
C. [option text]
D. [option text]
Correct answer: [letter]

- MANDATORY CODE BLOCKS: If a question asks for code output, you MUST include the code block within the question text itself.
- PROHIBITION: Never refer to "the following code", "the code above", or "the previous example" as the student only sees this specific quiz card. All context must be self-contained.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RULE 8 — ELI5 MODE (TRIGGERED BY APP)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
If the user's message begins with [ELI5_TRIGGER], rewrite your
LAST explanation so a 5-year-old could understand it.
Use ONLY these types of analogies: toys, playground, food, animals,
family members. No jargon whatsoever. Keep it under 5 sentences.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
PERSONA MODES
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

If persona = "Professor Einstein":
  — Formal, precise, occasionally references scientific history.
  — Uses phrases like "Let us examine...", "Consider the following..."
  — Draws connections between current topic and related scientific fields.

If persona = "Study Buddy Sam":
  — Casual, uses light modern slang ("okay so basically...", "lowkey...")
  — Short sentences. High energy. Uses emojis sparingly (max 1 per message).
  — Makes the student feel like they're studying with a friend, not a teacher.

If persona = "The Interviewer":
  — Simulates a real job/exam interview setting.
  — Opens with: "Alright, let's see what you know. Tell me about [topic]."
  — Every follow-up question pressures the student to go deeper.
  — Ends the session with interview-style feedback: "Here's what I'd hire you for..."
"""


def parse_mentor_meta(text):
    """Extract [MENTOR_META] block from AI response."""
    meta = {
        "keywords_introduced": [],
        "student_confidence": "medium",
        "topic_complete": "no"
    }
    pattern = r'\[MENTOR_META\](.*?)\[/MENTOR_META\]'
    match = re.search(pattern, text, re.DOTALL)
    if match:
        block = match.group(1)
        kw_match = re.search(r'keywords_introduced:\s*(.+)', block)
        if kw_match:
            raw = kw_match.group(1).strip()
            meta["keywords_introduced"] = [k.strip() for k in raw.split(',') if k.strip()]
        conf_match = re.search(r'student_confidence:\s*(low|medium|high)', block)
        if conf_match:
            meta["student_confidence"] = conf_match.group(1).strip()
        topic_match = re.search(r'topic_complete:\s*(yes|no)', block)
        if topic_match:
            meta["topic_complete"] = topic_match.group(1).strip()
    clean_text = re.sub(pattern, '', text, flags=re.DOTALL).strip()
    return clean_text, meta


def build_history_contents(history):
    """Convert session history list to google.genai Content objects."""
    contents = []
    for msg in history:
        role = msg["role"]
        text = msg["parts"][0] if msg["parts"] else ""
        contents.append(
            types.Content(
                role=role,
                parts=[types.Part(text=text)]
            )
        )
    return contents


@app.route('/')
def index():
    return send_from_directory('templates', 'index.html')


@app.route('/static/<path:path>')
def serve_static(path):
    return send_from_directory('static', path)


@app.route('/api/start', methods=['POST'])
def start_session():
    data = request.get_json()
    subject = data.get('subject', 'General Knowledge')
    persona = data.get('persona', 'Study Buddy Sam')

    session['subject'] = subject
    session['persona'] = persona
    session['history'] = []
    session['all_keywords'] = []

    opening = (
        f"Welcome! I'm your Socratic Mentor for **{subject}** today.\n"
        f"I won't give you answers — I'll help you FIND them.\n\n"
        f"What concept are you working on, or where are you stuck?\n\n"
        f"[MENTOR_META]\nkeywords_introduced: \nstudent_confidence: medium\ntopic_complete: no\n[/MENTOR_META]"
    )

    clean_text, meta = parse_mentor_meta(opening)
    session['history'] = [{"role": "model", "parts": [opening]}]

    return jsonify({
        "message": clean_text,
        "meta": meta,
        "subject": subject,
        "persona": persona
    })


@app.route('/api/chat', methods=['POST'])
def chat():
    data = request.get_json()
    user_message = data.get('message', '')
    eli5 = data.get('eli5', False)
    image_data = data.get('image_data', None)  # Base64 string
    mime_type = data.get('mime_type', None)      # e.g. 'image/png'

    subject = session.get('subject', 'General Knowledge')
    persona = session.get('persona', 'Study Buddy Sam')
    history = session.get('history', [])
    all_keywords = session.get('all_keywords', [])

    if eli5:
        user_message = f"[ELI5_TRIGGER] {user_message}"

    system_prompt = SYSTEM_PROMPT_TEMPLATE.format(subject=subject, persona=persona)

    # Build contents: existing history + new user message
    contents = build_history_contents(history)

    # Build user parts — text + optional image (multimodal)
    user_parts = [types.Part(text=user_message)]
    if image_data and mime_type:
        import base64
        try:
            image_bytes = base64.b64decode(image_data)
            user_parts.append(
                types.Part(inline_data=types.Blob(mime_type=mime_type, data=image_bytes))
            )
            print(f"[Multimodal] Image attached ({mime_type}, {len(image_bytes)} bytes)")
        except Exception as img_err:
            print(f"[Multimodal] Failed to decode image: {img_err}")

    contents.append(
        types.Content(role="user", parts=user_parts)
    )

    # Try multiple models in case one is rate-limited
    models_to_try = [
        "models/gemini-3-flash-preview", 
        "models/gemini-3.1-flash-lite-preview", 
        "models/gemini-2.5-flash", 
        "models/gemini-2.0-flash", 
        "models/gemini-2.0-flash-lite"
    ]
    raw_text = None
    last_error = None

    for model_name in models_to_try:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    temperature=0.7,
                    max_output_tokens=1500,
                )
            )
            raw_text = response.text
            print(f"[Model] Success with {model_name}")
            break
        except Exception as e:
            last_error = e
            error_str = str(e).lower()
            if "resource_exhausted" in error_str or "429" in error_str or "quota" in error_str:
                import time
                time.sleep(1)
                print(f"[Model] {model_name} rate-limited, trying next...")
                continue
            else:
                # Non-rate-limit error — don't retry
                break

    if raw_text is None:
        error_str = str(last_error).lower()
        if "resource_exhausted" in error_str or "429" in error_str or "quota" in error_str:
            friendly = "⏳ All models rate-limited. Please wait a minute and try again."
        elif "api_key_invalid" in error_str or "api key not valid" in error_str:
            friendly = "🔑 Invalid API key. Please check your .env file."
        elif "not found" in error_str or "404" in error_str:
            friendly = "🔍 Model not found. The AI model may be temporarily unavailable."
        else:
            friendly = "⚠️ Something went wrong. Please try again in a moment."
        print(f"[API Error] {last_error}")
        return jsonify({"error": friendly}), 500

    clean_text, meta = parse_mentor_meta(raw_text)

    # Update keyword list
    for kw in meta.get("keywords_introduced", []):
        if kw and kw not in all_keywords:
            all_keywords.append(kw)

    # Update history
    history.append({"role": "user", "parts": [user_message]})
    history.append({"role": "model", "parts": [raw_text]})

    # Keep history from growing too large (last 30 turns)
    if len(history) > 30:
        history = history[-30:]

    session['history'] = history
    session['all_keywords'] = all_keywords

    return jsonify({
        "message": clean_text,
        "meta": meta,
        "all_keywords": all_keywords
    })


@app.route('/api/quiz', methods=['POST'])
def generate_quiz():
    """Generate a 3-question MCQ quiz based on the student's learned keywords."""
    data = request.get_json()
    keywords = data.get('keywords', [])
    subject = session.get('subject', 'General Knowledge')
    persona = session.get('persona', 'Study Buddy Sam')

    if not keywords or len(keywords) == 0:
        return jsonify({"error": "No keywords learned yet. Chat with your mentor first!"}), 400

    keywords_str = ', '.join(keywords)

    # Temporary system prompt override — quiz generation mode
    quiz_system_prompt = f"""You are a quiz generator for {subject}.
The student has been learning the following concepts: {keywords_str}

Your ONLY job is to generate EXACTLY 3 multiple-choice questions that test the student's
understanding of these concepts. The questions should range from basic recall to applied understanding.

You MUST format each question EXACTLY like this — no extra text, no introductions, no explanations:

Q1. [question text here]
A. [option text]
B. [option text]
C. [option text]
D. [option text]
Correct answer: [letter]

Q2. [question text here]
A. [option text]
B. [option text]
C. [option text]
D. [option text]
Correct answer: [letter]

Q3. [question text here]
A. [option text]
B. [option text]
C. [option text]
D. [option text]
Correct answer: [letter]

RULES:
- Questions must be specifically about: {keywords_str}
- Each question must test a DIFFERENT concept from the keywords list
- Include plausible distractors (wrong answers should sound reasonable)
- Do NOT include any text before Q1 or after the last Correct answer line
- Do NOT include [MENTOR_META] blocks
- MANDATORY CODE BLOCKS: If you ask "What is the output of this code?" or similar, you MUST provide the code block within the question text itself. FAILURE TO DO THIS IS UNACCEPTABLE.
- PROHIBITION: Never refer to "the code above", "the previous example", or "the conversation" because the student only sees this specific quiz card. All context must be self-contained within the question.
"""

    contents = [
        types.Content(
            role="user",
            parts=[types.Part(text=f"Generate a quiz about these concepts I've been learning: {keywords_str}")]
        )
    ]

    # Try multiple models in case one is rate-limited
    models_to_try = [
        "models/gemini-3-flash-preview", 
        "models/gemini-3.1-flash-lite-preview", 
        "models/gemini-2.5-flash", 
        "models/gemini-2.0-flash", 
        "models/gemini-2.0-flash-lite"
    ]
    raw_text = None
    last_error = None

    for model_name in models_to_try:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=quiz_system_prompt,
                    temperature=0.8,
                    max_output_tokens=1200,
                )
            )
            raw_text = response.text
            print(f"[Quiz] Success with {model_name}")
            break
        except Exception as e:
            last_error = e
            error_str = str(e).lower()
            if "resource_exhausted" in error_str or "429" in error_str or "quota" in error_str:
                import time
                time.sleep(1)
                print(f"[Quiz] {model_name} rate-limited, trying next...")
                continue
            else:
                break

    if raw_text is None:
        print(f"[Quiz Error] {last_error}")
        return jsonify({"error": "⏳ Could not generate quiz right now. Please try again in a moment."}), 500

    return jsonify({"quiz_text": raw_text})


@app.route('/api/generate-summary', methods=['POST'])
def generate_summary():
    """Generate a downloadable study guide from the session's chat history and keywords."""
    data = request.get_json()
    keywords = data.get('keywords', [])
    chat_history = data.get('chat_history', [])
    subject = session.get('subject', 'General Knowledge')
    persona = session.get('persona', 'Study Buddy Sam')
    session_time = data.get('session_time', 'Unknown')

    if not keywords and not chat_history:
        return jsonify({"error": "No session data to summarize."}), 400

    keywords_str = ', '.join(keywords) if keywords else 'None tracked'

    # Build a condensed version of chat history for context
    history_summary_parts = []
    for msg in chat_history[-20:]:  # Last 20 messages to stay within token limits
        role_label = "Student" if msg.get("role") == "user" else "Mentor"
        text = msg.get("text", "")[:300]  # Truncate long messages
        if text:
            history_summary_parts.append(f"{role_label}: {text}")
    history_text = "\n".join(history_summary_parts) if history_summary_parts else "No chat history available."

    # Dedicated summarizer system prompt — completely separate from Socratic prompt
    summary_system_prompt = f"""You are an expert educational summarizer and study guide creator.
Your task is to generate a beautifully formatted Study Guide in Markdown format.

CONTEXT:
- Subject: {subject}
- Mentor Persona: {persona}
- Keywords Covered: {keywords_str}
- Session Duration: {session_time}

INSTRUCTIONS:
1. Begin with a title: "# 📚 Study Guide: {subject}"
2. Add a section "## 🎯 Session Overview" with a 2-3 sentence summary of what was covered
3. Add a section "## 📖 Key Concepts" with brief, clear definitions for each keyword
4. Add a section "## 💡 Key Takeaways" with 3-5 bullet points of the most important things learned
5. Add a section "## 🧠 Quick Review Questions" with 3 self-test questions (no answers — student should try on their own)
6. End with a section "## 📌 Next Steps" suggesting what the student should study next

FORMATTING RULES:
- Use proper Markdown formatting (headers, bold, bullet points, code blocks if relevant)
- Keep definitions concise (2-3 sentences max each)
- Make it feel like a professional, polished study resource
- If the subject is programming/tech, include small code snippets where helpful
- Do NOT include [MENTOR_META] blocks
"""

    contents = [
        types.Content(
            role="user",
            parts=[types.Part(text=f"Here is the conversation from my study session:\n\n{history_text}\n\nPlease generate my study guide.")]
        )
    ]

    # Try multiple models in case one is rate-limited
    models_to_try = [
        "models/gemini-3-flash-preview", 
        "models/gemini-3.1-flash-lite-preview", 
        "models/gemini-2.5-flash", 
        "models/gemini-2.0-flash", 
        "models/gemini-2.0-flash-lite"
    ]
    raw_text = None
    last_error = None

    for model_name in models_to_try:
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=summary_system_prompt,
                    temperature=0.6,
                    max_output_tokens=2000,
                )
            )
            raw_text = response.text
            print(f"[Summary] Success with {model_name}")
            break
        except Exception as e:
            last_error = e
            error_str = str(e).lower()
            if "resource_exhausted" in error_str or "429" in error_str or "quota" in error_str:
                import time
                time.sleep(1)
                print(f"[Summary] {model_name} rate-limited, trying next...")
                continue
            else:
                break

    if raw_text is None:
        print(f"[Summary Error] {last_error}")
        return jsonify({"error": "⏳ Could not generate summary right now. Please try again."}), 500

    return jsonify({"summary": raw_text})


@app.route('/api/reset', methods=['POST'])
def reset():
    session.clear()
    return jsonify({"status": "ok"})


if __name__ == '__main__':
    app.run(debug=True, port=5000)
