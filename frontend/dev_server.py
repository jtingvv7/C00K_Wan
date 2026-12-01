"""
COOK_Wan frontend dev server.

Serves the frontend/ static files AND transparently proxies /api/* requests
to the Flask backend, so the browser sees one origin (no CORS issues).

No backend files are modified; this is a frontend development tool only.

Run from the project root:   py frontend/dev_server.py
Then open:                   http://127.0.0.1:8000/
"""

import http.server
import os
import socketserver
import urllib.error
import urllib.request

PORT = 8000
HOST = "0.0.0.0"  # listen on all interfaces so remote preview/port-forwarding works
BACKEND_ORIGIN = "http://127.0.0.1:5000"

FRONTEND_DIR = os.path.dirname(os.path.abspath(__file__))

PROXIED_PREFIXES = ("/api/",)


class ProxyHandler(http.server.SimpleHTTPRequestHandler):
    """Static files from frontend/, /api/* forwarded to the Flask backend."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=FRONTEND_DIR, **kwargs)

    # --- helpers -----------------------------------------------------

    def _is_api(self):
        return self.path.startswith(PROXIED_PREFIXES)

    def _proxy(self):
        url = BACKEND_ORIGIN + self.path
        body = None
        if "Content-Length" in self.headers:
            body = self.rfile.read(int(self.headers["Content-Length"]))

        req = urllib.request.Request(url, data=body, method=self.command)
        # Forward the headers the backend cares about (Content-Type etc.),
        # dropping hop-by-hop headers.
        for key in ("Content-Type", "Accept"):
            if key in self.headers:
                req.add_header(key, self.headers[key])

        try:
            with urllib.request.urlopen(req) as resp:
                self._send_backend_response(resp.status, resp.read(), dict(resp.headers))
        except urllib.error.HTTPError as err:
            self._send_backend_response(err.code, err.read(), dict(err.headers))
        except urllib.error.URLError:
            self._send_json(502, {"error": "Cannot reach the backend at " + BACKEND_ORIGIN})

    def _send_backend_response(self, status, body, headers):
        self.send_response(status)
        sent_ct = False
        for key, value in headers.items():
            if key.lower() in ("content-type", "content-length"):
                self.send_header(key, value)
                if key.lower() == "content-type":
                    sent_ct = True
        if not sent_ct:
            self.send_header("Content-Type", "application/json")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _send_json(self, status, payload):
        import json
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # --- HTTP verbs ----------------------------------------------------

    def do_POST(self):
        if self._is_api():
            self._proxy()
        else:
            self.send_error(405, "Only /api/* accepts POST")

    def do_GET(self):
        if self._is_api():
            self._proxy()
        else:
            super().do_GET()

    def do_PUT(self):
        if self._is_api():
            self._proxy()
        else:
            self.send_error(405, "Only /api/* accepts PUT")

    def do_DELETE(self):
        if self._is_api():
            self._proxy()
        else:
            self.send_error(405, "Only /api/* accepts DELETE")

    def do_OPTIONS(self):
        if self._is_api():
            self._proxy()
        else:
            self.send_response(204)
            self.end_headers()

    def log_message(self, format, *args):
        print("[dev_server]", self.address_string(), format % args)


class ReusableTCPServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    with ReusableTCPServer((HOST, PORT), ProxyHandler) as httpd:
        print(f"COOK_Wan frontend:  http://localhost:{PORT}/  (static files from {FRONTEND_DIR})")
        print(f"API proxy target:   {BACKEND_ORIGIN}  (/api/* is forwarded)")
        print("Press Ctrl+C to stop.")
        httpd.serve_forever()
