// Prints the What's new notes for one version as Markdown, for a GitHub release.
// Usage: node scripts/release-notes.js 1.0.0   (prints the title on the first line, then the notes)
// Used by .github/workflows/release.yml.
import { changelog } from '../src/lib/changelog.js';

const wanted = process.argv[2];
const release = changelog.find((r) => r.version === wanted);
if (!release) {
  console.error(`Version ${wanted} is not in src/lib/changelog.js. Add it there first.`);
  process.exit(1);
}
console.log(`v${release.version}: ${release.title}`);
console.log('');
console.log(`Released ${release.date}.`);
console.log('');
for (const change of release.changes) console.log(`- ${change}`);
