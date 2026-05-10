import os
import uuid
import subprocess
import shutil
from pathlib import Path
from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from google import genai
from google.genai import types
from typing import List, Optional
# \ec163364-6e9a-40bc-beea-8a9212a91ce3
# ======================
# CONFIG
# ======================

GEMINI_API_KEY = "AIzaSyB20tW4mzg0_GM9idmIIHE6MUUp9TY1FeQ"
genai_client = genai.Client(api_key=GEMINI_API_KEY)
MODEL_NAME = "gemini-2.5-flash"
MAX_RETRIES = 3

LETTER_AI_DIR = Path(__file__).parent.parent / "letter-ai"
TECTONIC_PATH = str(LETTER_AI_DIR / "tectonic.exe")
WORK_DIR = "tmp"
COMPILE_TIMEOUT = 30

os.makedirs(WORK_DIR, exist_ok=True)

print(f"Using Tectonic: {TECTONIC_PATH}")
print(f"Gemini API configured")

# ======================
# SESSION MANAGEMENT    
# ======================

from datetime import datetime

class SessionData:
    def __init__(self, session_id: str, latex: str, pdf_path: str, image_paths: List[str], job_dir: str):
        self.session_id = session_id
        self.latex = latex
        self.pdf_path = pdf_path
        self.image_paths = image_paths
        self.job_dir = job_dir
        self.created_at = datetime.now()
        self.last_modified = datetime.now()
        self.modification_count = 0

# In-memory session cache
session_cache: dict[str, SessionData] = {}

# ======================
# APP
# ======================

app = FastAPI(title="LaTeX PDF Compiler")

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ======================
# SCHEMA
# ======================

class PromptRequest(BaseModel):
    prompt: str
    image_paths: List[str] = []
    reference_path: Optional[str] = None

class CompileRequest(BaseModel):
    latex: str
    image_paths: List[str] = []

class CompileResponse(BaseModel):
    success: bool
    pdf_path: str | None = None
    error: str | None = None

class GenerateResponse(BaseModel):
    success: bool
    latex: str | None = None
    session_id: str | None = None
    error: str | None = None

class ImageUploadResponse(BaseModel):
    success: bool
    image_id: str | None = None
    image_path: str | None = None
    error: str | None = None

class ModifyRequest(BaseModel):
    session_id: str | None = None
    latex: str
    modification: str
    image_paths: List[str] = []
    reference_path: Optional[str] = None

class ModifyResponse(BaseModel):
    success: bool
    latex: str | None = None
    changed_page: int = 1
    error: str | None = None

# ======================
# UTILS
# ======================

from pypdf import PdfReader

def find_first_different_page(pdf_path_1: str, pdf_path_2: str) -> int:
    """Compare two PDFs and return the 1st page index (1-indexed) where text differs."""
    try:
        reader1 = PdfReader(pdf_path_1)
        reader2 = PdfReader(pdf_path_2)
        
        # Check lengths
        num_pages = min(len(reader1.pages), len(reader2.pages))
        
        for i in range(num_pages):
            text1 = reader1.pages[i].extract_text()
            text2 = reader2.pages[i].extract_text()
            
            if text1 != text2:
                return i + 1
        
        # If one PDF is longer, the first new page is the change
        if len(reader1.pages) != len(reader2.pages):
            return num_pages + 1
            
        return 1 # Default to page 1 if no text change detected
    except Exception as e:
        print(f"⚠️ Comparison error: {e}")
        return 1

# ======================
# UTILS
# ======================

def run_tectonic(tex_path: str, cwd: str) -> str | None:
    """Run tectonic, return error message or None if success."""
    try:
        subprocess.run(
            [TECTONIC_PATH, "-X", "compile", tex_path],
            cwd=cwd,
            timeout=COMPILE_TIMEOUT,
            check=True,
            capture_output=True
        )
        return None
    except subprocess.CalledProcessError as e:
        return e.stderr.decode("utf-8", errors="ignore")
    except subprocess.TimeoutExpired:
        return "Compilation timed out"

def check_latex_safety(latex: str) -> str | None:
    """Scan LaTeX for common unescaped characters that cause crashes."""
    import re
    # Look for potentially unescaped characters in text blocks 
    # (Simplified check: looks for & not preceded by \)
    for match in re.finditer(r'(?<!\\)&', latex):
        # Tables use & to separate columns. We check if it's inside a tabular/align/array block.
        preceding_text = latex[:match.start()]
        # Check if the most recent \begin is a table/math environment that uses &
        last_begin = re.findall(r'\\begin\{(tabular|array|align|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|tabularx)\}', preceding_text)
        last_end = re.findall(r'\\end\{(tabular|array|align|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|tabularx)\}', preceding_text)
        
        if len(last_begin) > len(last_end):
            # We are likely inside a table
            continue

        return f"Misplaced alignment tab character &: find all '&' in text and escape them as '\\&'"
    
    # Check for unescaped _ in text (not subscript)
    # We ignore underscores that are part of commands or filenames in [args]
    # This regex looks for _ not preceded by \ and NOT inside a command like \includegraphics{..._...}
    # However, a simpler way is to just look for common patterns.
    
    # Find all unescaped underscores
    for match in re.finditer(r'(?<!\\)_', latex):
        # Improved check: is it inside a command block or filename?
        # We look for \command{..._...} patterns
        preceding_text = latex[:match.start()]
        if re.search(r'\\[a-zA-Z]+\{[^{}]*$', preceding_text):
            continue
            
        return f"Unescaped underscore _: escape as '\\_' in text or use math mode $...$ for subscripts."

    # Check for unescaped $ (must be in pairs or escaped)
    dollar_count = latex.count('$') - latex.count(r'\$')
    if dollar_count % 2 != 0:
        return "Unbalanced '$' characters: ensure all math mode blocks are closed or escape '$' as '\\$'"

    return None

# ======================
# PROMPTS
# ======================

LATEX_GENERATION_PROMPT = """Generate ONLY valid LaTeX code that compiles WITHOUT ERRORS.

STRICT: DO NOT INCLUDE ANY EXPLANATIONS, PREAMBLES, OR CONVERSATIONAL TEXT. OUTPUT ONLY RAW LATEX STARTING WITH \\documentclass.

CRITICAL CHARACTER ESCAPING RULES (NON-NEGOTIABLE):
1. The character '&' is a LaTeX control character. IN TEXT, IT MUST BE ESCAPED as \\&.
   - WRONG: "Research & Development"
   - CORRECT: "Research \\& Development"
2. The character '$' is for math mode. IN TEXT, IT MUST BE ESCAPED as \\$.
3. The character '_' is for subscripts. IN TEXT, IT MUST BE ESCAPED as \\_.
   - WRONG: "user_data", "my_project"
   - CORRECT: "user\\_data", "my\\_project"
4. The character '%' is for comments. IN TEXT, IT MUST BE ESCAPED as \\%.
5. The character '#' is for parameters. IN TEXT, IT MUST BE ESCAPED as \\#.
6. The character '^' is for superscripts. IN TEXT, IT MUST BE ESCAPED as \\^.
7. The character '{' and '}' are control characters. IN TEXT, ESCAPE as \\{ and \\}.

STRICT FORMATTING RULES:
1. ALL dimensions MUST have units: margin=1in NOT margin=1
2. Use \\textsubscript{2} for subscripts in text, NEVER use _ outside math mode.
3. NO fontspec, NO setmainfont packages.
4. Use standard packages: amsmath, geometry, graphicx, hyperref, ragged2e, booktabs, tcolorbox, tikz, tabularx, colortbl, eso-pic.

FLEXIBLE DOCUMENT GENERATION:
- Generate ANY type of document requested (letters, resumes, reports, invitations, etc.)
- Use appropriate sections and professional formatting (justified text, professional tables, etc.)

IMAGE SUPPORT:
- If images are mentioned, you MUST use \\usepackage{graphicx}.
- Images are stored in the './images/' subdirectory.
- CRITICAL: Use \\graphicspath{{images/}} in the preamble.
- CRITICAL: You MUST use ONLY the exact image filenames provided in the request.
- Use \\includegraphics[width=0.8\\textwidth]{FILENAME} (where FILENAME does NOT include 'images/' if \\graphicspath is set).
- If no images are provided, do NOT include any \\includegraphics commands.
- GRAPHICS REPLICATION: Use \\rule{\\textwidth}{0.4pt} for lines, and `tcolorbox` for shaded regions or borders.
- VISUAL BRANDING: Use TikZ with `[remember picture,overlay]` to replicate corner decorations, logos, or stamps seen in the reference.

BASIC STRUCTURE (adapt as needed):
\\documentclass{article}
\\usepackage{amsmath}
\\usepackage{geometry}
\\usepackage{graphicx}
\\usepackage{hyperref}
\\usepackage{ragged2e}
\\usepackage{booktabs}
\\usepackage{tcolorbox}
\\usepackage{tabularx}
\\usepackage{colortbl}
\\usepackage{eso-pic}
\\geometry{margin=1in}
\\graphicspath{{images/}}
\\begin{document}
[Your content here - use professional sections, headings, and balanced layouts]
\\end{document}

COMMON ERRORS TO AVOID:
- Missing "images/" prefix in \\includegraphics → WRONG
- \\geometry{margin=1} → WRONG (missing unit)
- Small, uncentered images → WRONG (looks unprofessional)
- Balanced, centered images → CORRECT

Output ONLY LaTeX code starting with \\documentclass."""

ERROR_FIX_PROMPT = """COMPILATION ERROR DETECTED - FIX AND RETURN COMPLETE CODE:

STRICT: DO NOT INCLUDE ANY EXPLANATIONS OR CONVERSATIONAL TEXT. OUTPUT ONLY RAW LATEX STARTING WITH \\documentclass.

ERROR MESSAGE:
ERROR_MESSAGE_PLACEHOLDER

SPECIFIC FIX INSTRUCTIONS:
- FOR "Unable to load picture": Ensure you are using \\includegraphics{images/FILENAME} and the filename is correct.
- FOR "Misplaced alignment tab character &": 
  Find EVERY '&' character on the reported line AND the line before it. Escape them as '\\&'.
- FOR "Missing $ inserted" or "Extra }, or forgotten $":
  Check for unescaped characters like '_', '^', '{', or '}'. If they are in text, you MUST escape them (\\_, \\^, \\{, \\}).
  If you are trying to use math, wrap the entire expression in $...$ (e.g., $E=mc^2$).
- FOR "Missing number, treated as zero":
  Ensure every number like '1' in a package config (like margin=1) has a unit (like 1in, 1cm, 0.5in).

Previous code (BROKEN):
LATEX_CODE_PLACEHOLDER

Output ONLY the corrected complete LaTeX code starting with \\documentclass."""

MODIFICATION_PROMPT = """You are modifying an existing LaTeX document based on user feedback.

STRICT: DO NOT INCLUDE ANY EXPLANATIONS OR CONVERSATIONAL TEXT. OUTPUT ONLY RAW LATEX STARTING WITH \\documentclass.

CURRENT LATEX CODE:
LATEX_CODE_PLACEHOLDER

AVAILABLE IMAGES (Use these exact filenames):
IMAGE_LIST_PLACEHOLDER

USER MODIFICATION REQUEST:
MODIFICATION_REQUEST_PLACEHOLDER

INSTRUCTIONS:
1. Apply the requested modification.
2. CRITICAL: Continue to ESCAPE ALL special characters (&, $, _, %, #) as (\\&, \\$, \\_, \\%, \\#) in any new text.
3. Make MINIMAL changes. Do not rewrite unchanged parts.
4. PRESERVE THE LAYOUT: Maintain graphical elements like rules, boxes, and spacing unless asked to change them.
5. IMAGE USAGE: Use direct filenames (as \\graphicspath is set). If updating a reference, ensure assets are placed in balanced, visually correct locations.
6. Ensure the modified code compiles perfectly and maintains the professional visual hierarchy.

Output ONLY the complete modified LaTeX code starting with \\documentclass."""


# ======================
# API
# ======================

@app.post("/compile", response_model=CompileResponse)
def compile_latex(req: CompileRequest):
    job_id = str(uuid.uuid4())
    job_dir = os.path.join(WORK_DIR, job_id)
    os.makedirs(job_dir, exist_ok=True)

    tex_file = os.path.join(job_dir, "doc.tex")
    pdf_file = os.path.join(job_dir, "doc.pdf")

    try:
        print(f"\n🚀 Job {job_id}: Compiling LaTeX...")
        
        # Copy images to job directory if provided
        if req.image_paths:
            images_dir = os.path.join(job_dir, "images")
            os.makedirs(images_dir, exist_ok=True)
            print(f"📦 Handling {len(req.image_paths)} image(s)...")
            for img_path in req.image_paths:
                if os.path.exists(img_path):
                    shutil.copy(img_path, images_dir)
                    print(f"  ✓ Copied: {os.path.basename(img_path)}")
                else:
                    print(f"  ⚠ MISSING SRC: {img_path}")
            
            # Post-copy verification
            actual_files = os.listdir(images_dir)
            print(f"  📂 Destination contains: {actual_files}")
        with open(tex_file, "w", encoding="utf-8") as f:
            f.write(req.latex)

        error = run_tectonic("doc.tex", job_dir)
        
        if error:
            print(f"  ✗ Compilation Error: {error[:100]}...")
            return {"success": False, "error": error}

        print(f"  ✅ Compilation Successful")
        return {"success": True, "pdf_path": os.path.abspath(pdf_file)}

    except Exception as e:
        print(f"  ✗ System Error: {e}")
        return {"success": False, "error": str(e)}

# ======================
# IMAGE UPLOAD
# ======================

@app.post("/upload-image", response_model=ImageUploadResponse)
async def upload_image(file: UploadFile = File(...)):
    """Upload an image for inclusion in PDF"""
    try:
        # Validate file type
        allowed_extensions = {".png", ".jpg", ".jpeg", ".pdf"}
        file_ext = os.path.splitext(file.filename or "")[1].lower()
        
        if file_ext not in allowed_extensions:
            return {"success": False, "error": f"Invalid file type. Allowed: {allowed_extensions}"}
        
        # Create unique ID and storage path
        image_id = str(uuid.uuid4())
        image_dir = os.path.join(WORK_DIR, "images")
        os.makedirs(image_dir, exist_ok=True)
        
        # Save with original extension
        image_filename = f"{image_id}{file_ext}"
        image_path = os.path.join(image_dir, image_filename)
        
        # Write file
        with open(image_path, "wb") as f:
            content = await file.read()
            f.write(content)
        
        print(f"✓ Uploaded image: {image_filename}")
        
        return {
            "success": True,
            "image_id": image_id,
            "image_path": os.path.abspath(image_path)
        }
        
    except Exception as e:
        print(f"✗ Image upload error: {e}")
        return {"success": False, "error": str(e)}

# ======================
# PROMPT -> LATEX GENERATION
# ======================

@app.post("/generate", response_model=GenerateResponse)
def generate_latex_from_prompt(req: PromptRequest):
    latex = None
    last_error = None
    
    for attempt in range(1, MAX_RETRIES + 1):
        print(f"\nAttempt {attempt}/{MAX_RETRIES}")
        
        try:
            # Generate LaTeX
            if attempt == 1:
                # First attempt: use main prompt
                full_prompt = f"{LATEX_GENERATION_PROMPT}\n\nRequest: {req.prompt}"
                
                # Add image information if images are provided
                if req.image_paths:
                    image_filenames = [os.path.basename(p) for p in req.image_paths]
                    full_prompt += f"\n\nAvailable images (use these exact filenames):\n"
                    for i, filename in enumerate(image_filenames, 1):
                        full_prompt += f"{i}. {filename}\n"
                
                # Handle Cloning Mode and Multimodal Payload
                parts = [types.Part(text=full_prompt)]
                if req.reference_path and os.path.exists(req.reference_path):
                    print(f"🧬 CLONE MODE ACTIVE: Analyzing reference {os.path.basename(req.reference_path)}...")
                    with open(req.reference_path, "rb") as f:
                        ref_bytes = f.read()
                    
                    mime = "image/png"
                    if req.reference_path.lower().endswith(".pdf"):
                        mime = "application/pdf"
                    elif req.reference_path.lower().endswith(".jpg") or req.reference_path.lower().endswith(".jpeg"):
                        mime = "image/jpeg"
                    
                    parts.append(types.Part(
                        inline_data=types.Blob(
                            data=ref_bytes,
                            mime_type=mime
                        )
                    ))
                    parts.append(types.Part(text="\n\nINSTRUCTION: Use the attached reference as a STYLE GUIDE for visual hierarchy, professional branding (colors, rules, boxes), and fonts. However, the CONTENT must be strictly based on the user's prompt. If the user requests a 'letter' or different information, adapt the reference's styling into that format. Focus on replicating the professional look-and-feel while serving the user's specific informational needs."))
                
                contents = [types.Content(role="user", parts=parts)]
            else:
                # Retry
                retry_prompt = ERROR_FIX_PROMPT.replace(
                    "ERROR_MESSAGE_PLACEHOLDER", str(last_error or "Unknown error")
                ).replace(
                    "LATEX_CODE_PLACEHOLDER", str(latex or "")
                )
                contents = [types.Content(role="user", parts=[types.Part(text=retry_prompt)])]
            
            response = genai_client.models.generate_content(
                model=MODEL_NAME,
                contents=contents
            )
            
            if not response or not hasattr(response, 'text') or response.text is None:
                raise RuntimeError("Gemini returned empty response")
            
            raw_text = response.text.strip()
            
            # STRICTOR EXTRACTION: Find the first \documentclass and ignore everything before it
            import re
            doc_match = re.search(r'\\documentclass.*', raw_text, re.DOTALL)
            if doc_match:
                latex = doc_match.group(0)
            else:
                latex = raw_text
                
            latex = latex.replace("```latex", "").replace("```", "").strip()
            
            if not latex:
                raise RuntimeError("Generated LaTeX is empty")
            
            print(f"✓ Generated {len(latex)} chars")
            
            # Test compilation
            job_id = str(uuid.uuid4())
            job_dir = os.path.join(WORK_DIR, job_id)
            os.makedirs(job_dir, exist_ok=True)
            
            # Copy images to test directory if provided
            if req.image_paths:
                images_dir = os.path.join(job_dir, "images")
                os.makedirs(images_dir, exist_ok=True)
                for img_path in req.image_paths:
                    if os.path.exists(img_path):
                        shutil.copy(img_path, images_dir)
            
            tex_file = os.path.join(job_dir, "doc.tex")
            
            with open(tex_file, "w", encoding="utf-8") as f:
                f.write(latex)
            
            error = run_tectonic("doc.tex", job_dir)
            
            # Additional pre-flight check if compilation fails or as extra safety
            safety_error = check_latex_safety(latex)
            
            if error is None:
                if safety_error:
                    print(f"⚠️ Tectonic passed but safety check found potential issue: {safety_error}")
                # Success!
                print(f"✓ Compilation successful on attempt {attempt}")
                
                # Create and cache session
                session_id = str(uuid.uuid4())
                session_cache[session_id] = SessionData(
                    session_id=session_id,
                    latex=latex,
                    pdf_path=os.path.abspath(os.path.join(job_dir, "doc.pdf")),
                    image_paths=req.image_paths,
                    job_dir=job_dir
                )
                
                return {
                    "success": True, 
                    "latex": latex,
                    "session_id": session_id
                }
            else:
                # Failed, prepare for retry
                print(f"✗ Compilation failed: {error[:200]}")
                # Use safety error if it exists as it's often more readable for Gemini
                last_error = safety_error if safety_error else error
                
        except Exception as e:
            print(f"✗ Error: {e}")
            last_error = str(e)
        
        if attempt == MAX_RETRIES:
            return {
                "success": False,
                "error": f"Failed after {MAX_RETRIES} attempts. Last error: {last_error}"
            }
    
    return {"success": False, "error": "Max retries exceeded"}

# ======================
# CHAT-BASED MODIFICATION
# ======================

@app.post("/modify", response_model=ModifyResponse)
def modify_latex(req: ModifyRequest):
    """Modify existing LaTeX based on natural language request"""
    latex = None
    last_error = None
    
    # Use session if available
    session = None
    if req.session_id and req.session_id in session_cache:
        session = session_cache[req.session_id]
        print(f"✓ Using existing session: {req.session_id}")
    
    for attempt in range(1, MAX_RETRIES + 1):
        print(f"\nModification attempt {attempt}/{MAX_RETRIES}")
        
        try:
            # Prepare image list
            image_list = "None"
            current_image_paths = req.image_paths
            
            if session:
                current_image_paths = list(set(current_image_paths + session.image_paths))
                
            if current_image_paths:
                image_filenames = [os.path.basename(p) for p in current_image_paths]
                image_list = ", ".join(image_filenames)
            
            # Generate modification prompt
            if attempt == 1:
                # First attempt: use modification prompt
                full_prompt = MODIFICATION_PROMPT.replace(
                    "LATEX_CODE_PLACEHOLDER", req.latex
                ).replace(
                    "MODIFICATION_REQUEST_PLACEHOLDER", req.modification
                ).replace(
                    "IMAGE_LIST_PLACEHOLDER", image_list
                )
                
                parts = [types.Part(text=full_prompt)]
                
                # Carry forward reference in modification if provided (for consistency in cloning)
                if req.reference_path and os.path.exists(req.reference_path):
                    with open(req.reference_path, "rb") as f:
                        ref_bytes = f.read()
                    
                    mime = "image/png"
                    if req.reference_path.lower().endswith(".pdf"):
                        mime = "application/pdf"
                    elif req.reference_path.lower().endswith(".jpg") or req.reference_path.lower().endswith(".jpeg"):
                        mime = "image/jpeg"
                        
                    parts.append(types.Part(
                        inline_data=types.Blob(
                            data=ref_bytes,
                            mime_type=mime
                        )
                    ))
                    parts.append(types.Part(text="\n\nREMINDER: Maintain the structural replication of the original reference document while applying these modifications."))
                
                contents = [types.Content(role="user", parts=parts)]
            else:
                # Retry
                retry_prompt = ERROR_FIX_PROMPT.replace(
                    "ERROR_MESSAGE_PLACEHOLDER", str(last_error or "Unknown error")
                ).replace(
                    "LATEX_CODE_PLACEHOLDER", str(latex or "")
                )
                contents = [types.Content(role="user", parts=[types.Part(text=retry_prompt)])]
            
            response = genai_client.models.generate_content(
                model=MODEL_NAME,
                contents=contents
            )
            
            if not response or not hasattr(response, 'text') or response.text is None:
                raise RuntimeError("Gemini returned empty response")
            
            raw_text = response.text.strip()
            
            # STRICTOR EXTRACTION: Find the first \documentclass and ignore everything before it
            import re
            doc_match = re.search(r'\\documentclass.*', raw_text, re.DOTALL)
            if doc_match:
                latex = doc_match.group(0)
            else:
                latex = raw_text

            latex = latex.replace("```latex", "").replace("```", "").strip()
            
            if not latex:
                raise RuntimeError("Modified LaTeX is empty")
            
            print(f"✓ Modified {len(latex)} chars")
            
            # Test compilation
            job_id = str(uuid.uuid4())
            job_dir = os.path.join(WORK_DIR, job_id)
            
            # If we have a session, we can reuse its directory for speed or at least its images
            if session:
                # Reusing existing job directory if possible would be faster, 
                # but to be safe we'll use a new one and copy images
                os.makedirs(job_dir, exist_ok=True)
                images_dir = os.path.join(job_dir, "images")
                os.makedirs(images_dir, exist_ok=True)
                
                # Copy images from previous session job dir
                old_images_dir = os.path.join(session.job_dir, "images")
                if os.path.exists(old_images_dir):
                    for item in os.listdir(old_images_dir):
                        s = os.path.join(old_images_dir, item)
                        d = os.path.join(images_dir, item)
                        if os.path.isfile(s):
                            shutil.copy2(s, d)
            else:
                os.makedirs(job_dir, exist_ok=True)
            
            # Copy new images if any
            if req.image_paths:
                images_dir = os.path.join(job_dir, "images")
                os.makedirs(images_dir, exist_ok=True)
                for img_path in req.image_paths:
                    if os.path.exists(img_path):
                        shutil.copy(img_path, images_dir)
            
            tex_file = os.path.join(job_dir, "doc.tex")
            with open(tex_file, "w", encoding="utf-8") as f:
                f.write(latex)
            
            error = run_tectonic("doc.tex", job_dir)
            
            # Additional pre-flight check 
            safety_error = check_latex_safety(latex)
            
            if error is None:
                # Success!
                print(f"✓ Modification successful on attempt {attempt}")
                
                # Update session or create new one
                changed_page = 1
                new_pdf_path = os.path.abspath(os.path.join(job_dir, "doc.pdf"))
                
                if session:
                    # Detect change!
                    old_pdf_path = session.pdf_path
                    if old_pdf_path and os.path.exists(old_pdf_path):
                        changed_page = find_first_different_page(old_pdf_path, new_pdf_path)
                        print(f"🎯 Detected first change on page: {changed_page}")
                    
                    session.latex = latex
                    session.pdf_path = new_pdf_path
                    session.image_paths = current_image_paths
                    session.job_dir = job_dir
                    session.last_modified = datetime.now()
                    session.modification_count += 1
                
                return {
                    "success": True, 
                    "latex": latex,
                    "changed_page": changed_page
                }
            else:
                # Failed, prepare for retry
                print(f"✗ Compilation failed: {error[:200]}")
                # Use safety error if it exists as it's often more readable for Gemini
                last_error = safety_error if safety_error else error
                
        except Exception as e:
            print(f"✗ Error: {e}")
            last_error = str(e)
        
        if attempt == MAX_RETRIES:
            return {
                "success": False,
                "error": f"Failed after {MAX_RETRIES} attempts. Last error: {last_error}"
            }
    
    return {"success": False, "error": "Max retries exceeded"}
            

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
