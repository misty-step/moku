# Moku's engine: KataGo (CPU, Eigen) with its strong 18-block network and the
# human-style network used to imitate players of a chosen rank.
FROM node:24-bookworm-slim AS fetch
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl unzip \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /katago
RUN curl -fsSL -o katago.zip https://github.com/lightvector/KataGo/releases/download/v1.19.0/katago-v1.19.0-eigenavx2-linux-x64.zip \
  && echo "26cd577b80600e07de45a691104fcdedd9e26b8709e2fb7af860ec90e5f18bac  katago.zip" | sha256sum -c \
  && unzip -q katago.zip katago && rm katago.zip \
  && ./katago --appimage-extract >/dev/null && mv squashfs-root engine && rm katago
RUN curl -fsSL -o main.bin.gz https://media.katagotraining.org/uploaded/networks/models/kata1/kata1-b18c384nbt-s9996604416-d4316597426.bin.gz \
  && echo "9d7a6afed8ff5b74894727e156f04f0cd36060a24824892008fbb6e0cba51f1d  main.bin.gz" | sha256sum -c
RUN curl -fsSL -o human.bin.gz https://media.katagotraining.org/uploaded/networks/models_extra/b18c384nbt-humanv0.bin.gz \
  && echo "637746e44f0efe00ad1245a50aa9bbf0716efe364c43965ead97bd6835d84ab5  human.bin.gz" | sha256sum -c

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libssl3 \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /katago
COPY --from=fetch /katago /katago
COPY analysis.cfg server.mjs ./
EXPOSE 8080
CMD ["node", "server.mjs"]
