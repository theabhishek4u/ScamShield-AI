FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080 \
    GOOGLE_CLOUD_LOCATION=asia-south1 \
    GOOGLE_GENAI_USE_ENTERPRISE=true

WORKDIR /app

# Create a dedicated non-root user for Cloud Run runtime security
RUN addgroup --system appgroup && adduser --system --ingroup appgroup appuser

COPY requirements.txt ./
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

COPY app ./app

RUN chown -R appuser:appgroup /app
USER appuser

EXPOSE 8080

# Bind to 0.0.0.0 on the injected Cloud Run $PORT with 1 worker (max-instances=1 enforces service-wide rate limit)
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1 --no-access-log"]
