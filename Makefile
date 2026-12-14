.PHONY: release release-backend release-frontend run dev clean fmt vet lint

BINARY := dist/kanju

release: release-frontend release-backend

release-backend:
	rm -rf backend/ui/dist && mkdir -p backend/ui/dist
	if [ -d web-react/dist ]; then cp -R web-react/dist/. backend/ui/dist/; fi
	CGO_ENABLED=0 go build -ldflags "-X main.buildTime=$(shell date '+%Y-%m-%dT%H:%M:%S') -X main.gitCommit=$(shell git rev-parse HEAD 2>/dev/null || echo unknown)" -o $(BINARY) ./cmd/kanju

release-frontend:
	cd web-react && npm run build

run: release-backend
	./$(BINARY) -p 28088

dev:
	./deploy/build.sh run

fmt:
	gofmt -w backend/

vet:
	go vet ./backend/...

lint: fmt vet
	@command -v golangci-lint >/dev/null 2>&1 && golangci-lint run ./backend/... || echo "golangci-lint 未安装，已跳过 (可选)"

clean:
	rm -rf dist web-react/dist web-react/node_modules
