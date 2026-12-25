"""Run the dashboard on your own computer:  python serve.py

Then open the address it prints. Your phone or iPad can use the second address
if it is on the same Wi-Fi.
"""
import functools
import http.server
import pathlib
import socket
import sys

HERE = pathlib.Path(__file__).parent


class Handler(http.server.SimpleHTTPRequestHandler):
    # Some Windows setups get these wrong, which stops the app from loading.
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript",
                      ".wasm": "application/wasm", ".py": "text/plain"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")   # always show your latest edit
        super().end_headers()

    def log_message(self, *args):
        pass


def wifi_address():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 80))    # picks a network; nothing is sent
            return s.getsockname()[0]
        except OSError:
            return None


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = http.server.ThreadingHTTPServer(
        ("0.0.0.0", port), functools.partial(Handler, directory=str(HERE)))
    print(f"This computer:  http://localhost:{port}")
    if wifi_address():
        print(f"Phone or iPad:  http://{wifi_address()}:{port}")
    print("Press Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
