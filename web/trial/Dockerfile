# Only the speech service gets the release binaries and weights.
FROM python:3.12-slim-bookworm AS base
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 libgomp1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /trial
ENV PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1

FROM base AS build
RUN apt-get update && apt-get install -y --no-install-recommends libarchive-tools \
    && pip install --no-cache-dir uv==0.14.0
COPY prepare.py release.json models.py ./
RUN python prepare.py && python models.py

FROM base
COPY --from=build --chown=65534:65534 /trial/.runtime .runtime
COPY server.py prepare.py release.json profile.cjs ./
USER 65534:65534
EXPOSE 80
CMD ["python", "server.py", "--hosted"]
