# 常驻转写进程：stdin 每行一个 {"id","path","prompt"}，stdout 每行一个 {"id","text"|"error"}。模型在第一条留言时才载入。
import json, os, sys
model = None
def out(o): print(json.dumps(o, ensure_ascii=False), flush=True)
for line in sys.stdin:
    job = json.loads(line)
    try:
        if model is None:
            from faster_whisper import WhisperModel
            model = WhisperModel(os.environ.get('MARK_MODEL') or 'large-v3-turbo', device='cpu', compute_type='int8', cpu_threads=6, local_files_only=True)
        if job.get('warm'):
            out({'id': job['id'], 'text': ''}); continue
        segs, _ = model.transcribe(job['path'], language='zh', beam_size=5, vad_filter=True, condition_on_previous_text=False, initial_prompt=job.get('prompt') or None)
        out({'id': job['id'], 'text': ''.join(s.text for s in segs).strip()})
    except Exception as e:
        out({'id': job['id'], 'error': f'{type(e).__name__}: {e}'})
