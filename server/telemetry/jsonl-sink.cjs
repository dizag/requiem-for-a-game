// jsonl-sink.cjs — JsonlSink: a TelemetrySink (telemetry-port.cjs) that
// appends JSON lines to a stream. It never blocks the event loop: while the
// stream's buffer is over maxBytes a line is dropped and counted; close()
// writes {kind:"sink.end", dropped, lines} and ends the stream.
"use strict";

class JsonlSink {
  // stream: a writable (fs.createWriteStream); now: ms since epoch; mono: a
  // monotonic ms clock; maxBytes: the most the stream may hold unwritten
  constructor({ stream, now = Date.now, mono = () => performance.now(), maxBytes = 4 << 20 }) {
    this.stream = stream; this.now = now; this.mono = mono; this.maxBytes = maxBytes;
    this.dropped = 0; this.lines = 0; this.closed = false; this.on = true;
  }

  emit(kind, fields) {
    if (this.closed) return;
    if (this.stream.writableLength > this.maxBytes) { this.dropped++; return; }
    const line = { ts: this.now(), mono: Math.round(this.mono() * 10) / 10, kind, ...fields };
    this.stream.write(JSON.stringify(line) + "\n");
    this.lines++;
  }

  close() {
    if (this.closed) return Promise.resolve();
    this.emit("sink.end", { dropped: this.dropped, lines: this.lines + 1 });
    this.closed = true;
    return new Promise((res) => this.stream.end(res));
  }
}

// a sink on a file (appended), the stream's errors only counted: the relay
// never stops for its log
function fileSink(fs, path) {
  const stream = fs.createWriteStream(path, { flags: "a" });
  const sink = new JsonlSink({ stream });
  stream.on("error", (e) => { sink.closed = true; console.error("[netlog] " + path + ": " + e.message); });
  return sink;
}

module.exports = { JsonlSink, fileSink };
