"""Local web server for the tests. Python's own keeps only 5 waiting connections and refuses the rest,
so a page now and then lost a script when several tests ran together."""
import functools, os, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
class Server(ThreadingHTTPServer): request_queue_size = 256; daemon_threads = True
class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm'}
    def log_message(self, *a): pass
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
Server(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 8766), functools.partial(Handler, directory=root)).serve_forever()
