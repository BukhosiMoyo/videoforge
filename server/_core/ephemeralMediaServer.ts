import express from "express";
import type { Server } from "http";

export class EphemeralMediaServer {
  private server: Server | null = null;
  public port: number = 0;
  public baseUrl: string = "";

  constructor(private mediaDir: string) {}

  async start(): Promise<string> {
    const app = express();

    app.use((req, res, next) => {
      res.header("Access-Control-Allow-Origin", "*");
      res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept");
      next();
    });

    app.use(
      express.static(this.mediaDir, {
        maxAge: 0,
        etag: false,
      })
    );

    return new Promise((resolve, reject) => {
      this.server = app.listen(0, "127.0.0.1", () => {
        const addr = this.server!.address();
        if (addr && typeof addr !== "string") {
          this.port = addr.port;
          this.baseUrl = `http://127.0.0.1:${this.port}`;
          resolve(this.baseUrl);
        } else {
          reject(new Error("Failed to get port for EphemeralMediaServer"));
        }
      });
      this.server.on("error", reject);
    });
  }

  async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          this.server = null;
          resolve();
        });
      } else {
        resolve();
      }
    });
  }
}
