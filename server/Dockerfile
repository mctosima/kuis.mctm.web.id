# The server only; the front end is served by Cloudflare. .github/workflows/release.yml builds it.
FROM golang:1.26 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG COMMIT=dev
RUN CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.commit=$COMMIT" -o /kuis .

FROM gcr.io/distroless/static-debian13:nonroot
LABEL org.opencontainers.image.source=https://github.com/mctosima/kuis.mctm.web.id
COPY --from=build /kuis /src/sample-quiz.json /
WORKDIR /
EXPOSE 3109
ENTRYPOINT ["/kuis", "-quiz", "/sample-quiz.json", "-web", "/no-front-end", "-public-url", "https://kuis.mctm.web.id", "-behind-cloudflare"]
