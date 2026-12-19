FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV HOME=/tmp/zhijing
WORKDIR /service

RUN groupadd --system --gid 10001 zhijing && useradd --system --uid 10001 --gid zhijing --home-dir /service zhijing
COPY pyproject.toml README.md ./
COPY src ./src
RUN pip install --no-cache-dir . && mkdir -p /service/logs && chown -R zhijing:zhijing /service/logs

USER zhijing
EXPOSE 8765
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8765/health', timeout=3)"
CMD ["python", "-m", "zhijing_openjiuwen.server"]
