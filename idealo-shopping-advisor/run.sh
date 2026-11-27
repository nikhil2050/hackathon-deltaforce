#!/usr/bin/env bash
# Usage: ./run.sh   -> http://localhost:8765
# Optional: GROQ_API_KEY=... (LLM constraint extraction; rule-based fallback without it)
#           ADVISOR_DATA=demo (force demo dataset)   ADVISOR_LLM=0 (rules only)
cd "$(dirname "$0")"; pip install -q -r requirements.txt 2>/dev/null || pip install -q --break-system-packages -r requirements.txt
exec python3 -m uvicorn server:app --host 0.0.0.0 --port "${PORT:-8765}"
