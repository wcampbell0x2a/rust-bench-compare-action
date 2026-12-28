import test from "node:test";
import assert from "node:assert";
import * as github from "@actions/github";

import { putArtifact, publishReport } from "../lib/artifact.js";

/** Gives each value in turn, and then repeats the last one. */
function sequence(values) {
  let index = 0;
  return async () => values[Math.min(index++, values.length - 1)];
}

function recorder() {
  const published = [];
  return {
    published,
    publish: async (body) => {
      published.push(body);
      return { number: 7, body };
    },
  };
}

test("artifact: a stable report is published one time", async () => {
  const { published, publish } = recorder();

  const artifact = await publishReport({
    readReport: sequence(["report"]),
    publish,
  });

  assert.deepEqual(published, ["report"]);
  assert.equal(artifact.number, 7);
});

test("artifact: a report that changes during the write is published again", async () => {
  const { published, publish } = recorder();

  const artifact = await publishReport({
    readReport: sequence(["a", "a+b"]),
    publish,
  });

  assert.deepEqual(published, ["a", "a+b"]);
  assert.equal(artifact.body, "a+b");
});

test("artifact: nothing is published without a report", async () => {
  const { published, publish } = recorder();

  const artifact = await publishReport({
    readReport: sequence([null]),
    publish,
  });

  assert.equal(artifact, null);
  assert.deepEqual(published, []);
});

test("artifact: publishing stops when a newer commit replaces the report", async () => {
  const { published, publish } = recorder();

  await publishReport({ readReport: sequence(["a", null]), publish });

  assert.deepEqual(published, ["a"]);
});

test("artifact: publishing fails if the report never settles", async () => {
  const { published, publish } = recorder();
  let count = 0;

  await assert.rejects(
    publishReport({
      readReport: async () => `report ${count++}`,
      publish,
      maxAttempts: 3,
    }),
    /still changes after 3 artifact writes/
  );
  assert.equal(published.length, 3);
});

test("artifact: an API error is not hidden", async () => {
  await assert.rejects(
    publishReport({
      readReport: sequence(["report"]),
      publish: async () => {
        throw new Error("Not Found");
      },
    }),
    /Not Found/
  );
});

test("artifact: the request matches the REST API", async () => {
  let request;
  const octokit = github.getOctokit("token", {
    request: {
      fetch: async (url, options) => {
        request = { url, ...options };
        return new Response(JSON.stringify({ number: 7 }), {
          status: 201,
          headers: { "content-type": "application/json" },
        });
      },
    },
  });

  const artifact = await putArtifact(octokit, {
    owner: "o",
    repo: "r",
    pullNumber: 12,
    name: "bench report",
    body: "## Results",
    commit: "a".repeat(40),
  });

  assert.equal(artifact.number, 7);
  assert.equal(request.method, "PUT");
  assert.equal(
    new URL(request.url).pathname,
    "/repos/o/r/pulls/12/artifacts/bench%20report"
  );
  assert.equal(request.headers["x-github-api-version"], "2026-03-10");
  assert.deepEqual(JSON.parse(request.body), {
    body: "## Results",
    commit_oid: "a".repeat(40),
  });
});
