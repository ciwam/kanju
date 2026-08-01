.PHONY: release release-backend release-frontend run dev clean fmt vet lint

BINARY := dist/kanju

release: release-frontend release-backend

release-backend:
	rm -rf backend/ui/dist && mkdir -p backend/ui/dist
	if [ -d web-react/dist ]; then cp -R web-react/dist/. backend/ui/dist/; fi
	CGO_ENABLED=0 go build -o $(BINARY) ./backend

release-frontend:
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
