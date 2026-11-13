package backend

import (
	"embed"
	"io/fs"
)

// uiDist 在编译期嵌入前端构建产物。构建流程（build.sh / Makefile）会先把
// web-react/dist 的内容拷贝到 backend/ui/dist，再由下面的 //go:embed 打包进
// 二进制。这样运行时无需单独的静态目录，二进制自带 SPA。
//
// 注意：//go:embed 不支持 ".." 路径，因此必须先把前端拷贝进 backend/ 内再嵌入。
//
//go:embed ui/dist
var uiDist embed.FS

// embeddedStatic 返回以 "ui/dist" 为根的内嵌静态文件系统。
func embeddedStatic() (fs.FS, error) {
	return fs.Sub(uiDist, "ui/dist")
}
