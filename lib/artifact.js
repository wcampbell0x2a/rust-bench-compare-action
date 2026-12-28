const API_VERSION = "2026-03-10";
const DEFAULT_MAX_ATTEMPTS = 5;

/**
 * Create or update the PR artifact `name` through the REST API. The endpoint is
 * in public preview, so `@actions/github` has no typed method for it.
 */
async function putArtifact(
  octokit,
  { owner, repo, pullNumber, name, body, commit }
) {
  const { data } = await octokit.request(
    "PUT /repos/{owner}/{repo}/pulls/{pull_number}/artifacts/{identifier}",
    {
      owner,
      repo,
      pull_number: pullNumber,
      identifier: name,
      body,
      commit_oid: commit,
      headers: { "x-github-api-version": API_VERSION },
    }
  );

  return data;
}

/**
 * Publish the report, and publish it again if it changed during the write.
 *
 * Parallel jobs publish the same artifact. Without the second read, a slow job
 * could replace a full report with one that has fewer sections.
 *
 * @param {object} args
 * @param {() => Promise<string|null>} args.readReport Reads the newest report,
 *   or gives `null` if there is no report for this commit.
 * @param {(body: string) => Promise<object>} args.publish
 * @returns The published artifact, or `null` if there was no report.
 * @throws If the report still changes after `maxAttempts` writes.
 */
async function publishReport({
  readReport,
  publish,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
}) {
  let artifact = null;
  let report = await readReport();

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (report === null) {
      return artifact;
    }

    artifact = await publish(report);

    const newest = await readReport();
    if (newest === report) {
      return artifact;
    }
    report = newest;
  }

  throw new Error(
    `The report still changes after ${maxAttempts} artifact writes.`
  );
}

export { putArtifact, publishReport };
