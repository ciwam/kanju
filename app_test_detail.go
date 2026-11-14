package main

import (
	"testing"

	"kanju/client/api"
	"kanju/client/app"

	"github.com/nsgo-dev/nsgo/core"
	"github.com/nsgo-dev/nsgo/nsgotest"
)

func TestDetailFlow(t *testing.T) {
	probe := api.New("http://127.0.0.1:53544")
	req, _ := probe.NewHealthRequest()
	resp, err := probe.Do(req)
	if err != nil {
		t.Skip("embedded backend not running")
	}
	resp.Body.Close()

	a := nsgotest.Start(t, func(cx *core.Scope) core.Node {
		state := app.SetupForTest(cx, "http://127.0.0.1:53544")
		state.Embedded.Set(true)
		state.User.Set(&api.User{ID: 0, Username: "本地", Role: "admin"})
		return app.Root(cx, state)
	}, nsgotest.Size(1000, 700))
	// 模拟首页点影片
	a.Press("id:shell") // ensure mounted
}
