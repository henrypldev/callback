// callback-tailnet puts Callback on your tailnet as its own machine,
// `callback`, the way callback-rs does: https://callback.<tailnet>.ts.net
// for every device on the tailnet, and nowhere else. It is a reverse proxy
// in front of the server on 127.0.0.1, built on tsnet (Tailscale as a
// library), so it needs neither the Tailscale app nor root.
//
// The compiled server starts it (apps/server/src/tailnet.ts) and reads
// nothing back: it writes its two lines for people, and `callback start`
// watches the log for them:
//
//	To add callback to your tailnet, open <url>
//	Callback is on your tailnet at <address>
//
// It exits when its stdin closes, so it never outlives the server.
package main

import (
	"context"
	"crypto/tls"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
	"time"

	"tailscale.com/tsnet"
)

func main() {
	// tsnet's dependencies log through the standard logger; only our own
	// lines belong in Callback's log.
	log.SetOutput(io.Discard)
	target, err := url.Parse(env("CALLBACK_TARGET", "http://127.0.0.1:3000"))
	if err != nil {
		fail("CALLBACK_TARGET: %v", err)
	}
	srv := &tsnet.Server{
		Hostname: env("TAILNET_NAME", "callback"),
		Dir:      os.Getenv("TAILNET_DIR"),
		AuthKey:  os.Getenv("TS_AUTH_KEY"),
		Logf:     func(string, ...any) {},
		UserLogf: func(string, ...any) {},
	}
	defer srv.Close()

	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		srv.Close()
		os.Exit(0)
	}()

	ctx := context.Background()
	if err := srv.Start(); err != nil {
		fail("%v", err)
	}
	lc, err := srv.LocalClient()
	if err != nil {
		fail("%v", err)
	}

	// Wait until it's on the tailnet; on the first run that means until
	// someone approves the new machine.
	told := ""
	for {
		st, err := lc.Status(ctx)
		if err == nil && st.BackendState == "Running" && st.Self != nil {
			break
		}
		if err == nil && st.AuthURL != "" && st.AuthURL != told {
			fmt.Printf("To add %s to your tailnet, open %s\n", srv.Hostname, st.AuthURL)
			told = st.AuthURL
		}
		time.Sleep(time.Second)
	}
	st, err := lc.Status(ctx)
	if err != nil {
		fail("%v", err)
	}

	proxy := &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) {
			r.SetURL(target)
			r.Out.Host = r.In.Host
			r.SetXForwarded()
		},
		// Stream as it comes: the change feed (/api/v1/events) never ends.
		FlushInterval: -1,
	}

	// HTTPS when the tailnet has HTTPS certificates turned on (DNS page of
	// the admin console), plain HTTP otherwise. WireGuard encrypts both.
	var ln net.Listener
	address := ""
	if len(st.CertDomains) > 0 {
		domain := st.CertDomains[0]
		// Get the certificate now, so the first visit doesn't wait for it.
		if _, _, err := lc.CertPair(ctx, domain); err != nil {
			fail("certificate for %s: %v", domain, err)
		}
		ln, err = srv.Listen("tcp", ":443")
		if err == nil {
			ln = tls.NewListener(ln, &tls.Config{GetCertificate: lc.GetCertificate})
		}
		address = "https://" + domain
	} else {
		ln, err = srv.Listen("tcp", ":80")
		address = "http://" + strings.TrimSuffix(st.Self.DNSName, ".")
	}
	if err != nil {
		fail("%v", err)
	}
	fmt.Printf("Callback is on your tailnet at %s\n", address)
	fail("%v", http.Serve(ln, proxy))
}

func fail(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "callback-tailnet: "+format+"\n", args...)
	os.Exit(1)
}

func env(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return fallback
}
