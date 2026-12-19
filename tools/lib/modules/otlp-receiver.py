# Takes OTLP/HTTP JSON the way an OpenTelemetry Collector's receiver does, and checks each request
# strictly against the official protobuf definitions (the opentelemetry-proto package): an unknown
# field, a wrong type, or a trace or span id that is not hex of the right length is refused with
# 400. Each request it takes is appended, as sent, to the file named by the second argument.
#
#   python -I otlp-receiver.py <port> <file>
import base64
import json
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from google.protobuf import json_format
from opentelemetry.proto.collector.logs.v1.logs_service_pb2 import ExportLogsServiceRequest
from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import ExportTraceServiceRequest

KINDS = {"/v1/logs": ("logs", ExportLogsServiceRequest), "/v1/traces": ("traces", ExportTraceServiceRequest)}
# OTLP/JSON writes these bytes fields as hex, where protobuf's JSON mapping expects base64.
HEX_IDS = {"traceId": 32, "spanId": 16, "parentSpanId": 16}


def as_protobuf_json(value):
    if isinstance(value, list):
        return [as_protobuf_json(item) for item in value]
    if not isinstance(value, dict):
        return value
    out = {}
    for key, item in value.items():
        if key in HEX_IDS and isinstance(item, str) and item != "":
            if re.fullmatch(f"[0-9a-f]{{{HEX_IDS[key]}}}", item) is None:
                raise ValueError(f"{key} {item!r} is not {HEX_IDS[key]} hex digits")
            out[key] = base64.b64encode(bytes.fromhex(item)).decode()
        else:
            out[key] = as_protobuf_json(item)
    return out


class Receiver(BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers.get("content-length", "0"))
        body = self.rfile.read(length)
        kind = KINDS.get(self.path)
        if kind is None:
            return self.answer(404, {"error": f"no such path {self.path}"})
        if self.headers.get("content-type", "").split(";")[0].strip() != "application/json":
            return self.answer(415, {"error": "OTLP/HTTP JSON must be sent as application/json"})
        try:
            sent = json.loads(body)
            json_format.ParseDict(as_protobuf_json(sent), kind[1]())
        except (ValueError, json_format.ParseError) as error:
            self.keep({"kind": kind[0], "refused": str(error)})
            return self.answer(400, {"error": str(error)})
        self.keep({"kind": kind[0], "request": sent})
        return self.answer(200, {})

    def keep(self, line):
        with open(sys.argv[2], "a", encoding="utf-8") as out:
            out.write(json.dumps(line) + "\n")

    def answer(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format, *args):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Receiver).serve_forever()
