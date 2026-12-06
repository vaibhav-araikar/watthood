import test from "node:test";
import assert from "node:assert/strict";

import http from "node:http";
import { once, EventEmitter } from "node:events";

import express from "express";

import { uploadAndReplaceProfileImage } from "../src/controllers/profileImage.controller.js";

// Verify concurrent upload protection
test(
  "Limit concurrent profile image uploads",
  {
    timeout: 15000,
  },
  async (t) => {
    const app = express();

    const events = new EventEmitter();

    app.post("/upload", (req, res, next) => {
      // Simulate authentication only inside tests
      req.auth = {
        userId: req.get("X-Test-User"),
      };

      uploadAndReplaceProfileImage(req, res, next);

      events.emit("request-entered");
    });

    const server = app.listen(0, "127.0.0.1");

    await once(server, "listening");

    t.after(async () => {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
    });

    const url = `http://127.0.0.1:${server.address().port}/upload`;

    // Hold an incomplete multipart upload
    const holdUpload = async (userId) => {
      const entered = once(events, "request-entered");

      const request = http.request(url, {
        method: "POST",

        headers: {
          "X-Test-User": userId,

          "Content-Type": "multipart/form-data; boundary=test-boundary",

          "Transfer-Encoding": "chunked",
        },
      });

      const completed = new Promise((resolve) => {
        request.on("response", (response) => {
          response.resume();

          response.on("end", () => {
            resolve(response.statusCode);
          });
        });

        request.on("error", () => {
          resolve(null);
        });
      });

      request.write("--test-boundary\r\n");

      await entered;

      return {
        request,
        completed,
      };
    };

    // Send a separate multipart request
    const sendRequest = async (userId) => {
      return await fetch(url, {
        method: "POST",

        headers: {
          "X-Test-User": userId,
        },

        body: new FormData(),

        signal: AbortSignal.timeout(5000),
      });
    };

    // Start first account upload
    const first = await holdUpload("user-one");

    // Reject simultaneous upload from same account
    const duplicate = await sendRequest("user-one");

    assert.equal(duplicate.status, 409);

    // Start second account upload
    const second = await holdUpload("user-two");

    // Reject third simultaneous upload
    const third = await sendRequest("user-three");

    assert.equal(third.status, 503);

    // End incomplete uploads
    first.request.end();
    second.request.end();

    assert.equal(await first.completed, 400);
    assert.equal(await second.completed, 400);

    // Verify upload slots were released
    const retry = await sendRequest("user-one");

    assert.equal(retry.status, 400);
  },
);
