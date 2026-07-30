.PHONY: build build-backend build-frontend run dev clean fmt vet lint

BINARY := dist/kanju

build: build-frontend build-backend

build-backend:
	CGO_ENABLED=0 go build -o $(BINARY) ./backend

build-frontend:
	cd web-react && npm run build

run:
	PORT=28088 STATIC_DIR=web-react/dist ./$(BINARY)

dev:
	./build.sh run

fmt:
	gofmt -w backend/

vet:
	go vet ./backend/...

lint: fmt vet
	@command -v golangci-lint >/dev/null 2>&1 && golangci-lint run ./backend/... || echo "golangci-lint 未安装，已跳过 (可选)"

clean:
	rm -rf dist web-react/dist web-react/node_modules
