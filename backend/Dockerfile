FROM python:3.11-slim
WORKDIR /app
COPY orchestrator/requirements-cloudrun.txt /tmp/req.txt
RUN pip install --no-cache-dir -r /tmp/req.txt
COPY orchestrator /app/orchestrator
ENV PYTHONPATH=/app
CMD ["sh", "-c", "uvicorn orchestrator.app:app --host 0.0.0.0 --port ${PORT:-8080}"]
