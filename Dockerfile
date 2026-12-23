# apt-dater-web: web UI for apt-dater-host, on Debian packages only.
FROM debian:trixie-slim

ARG DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3 python3-fastapi python3-uvicorn python3-websockets \
      python3-asyncssh python3-yaml python3-pydantic ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*

# Run as uid/gid 1000 by default so files in the /data bind mount stay owned
# by the host's first user.
RUN groupadd -g 1000 adw && useradd -u 1000 -g 1000 -d /data -M -s /usr/sbin/nologin adw

WORKDIR /opt/apt-dater-web
COPY app ./app

ENV ADW_DATA=/data \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1
VOLUME /data
EXPOSE 8080
USER adw

HEALTHCHECK --interval=60s --timeout=5s --start-period=20s \
  CMD python3 -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8080/api/health', timeout=4).status == 200 else 1)"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["python3", "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080", "--proxy-headers", "--forwarded-allow-ips", "*"]
