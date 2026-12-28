# Course files

Lessons in this folder are published to Ask Sunny and Ask Bubbles when a change to `courses/` is merged to `main`. The publisher inserts a lesson or updates the one it already created from that file. It does not change a lesson that was created in the app or imported, and it does not delete or unpublish a row when a file is removed.

You do not need database access. Add the file, open a pull request, and the check on the pull request confirms the file. Publishing happens after merge.

## File format

Put each lesson at `courses/<folder>/<lesson-name>.md`. Use lowercase letters, numbers, and hyphens. `courses/README.md` and anything under `courses/examples/` are checked and not published.

The file starts with frontmatter:

```yaml
---
track: Getting started
module: Welcome
title: How this course works
slug: how-this-course-works
order: 1
status: draft
targets:
  - sunny
  - bubbles
---
```

| Field | Meaning |
| --- | --- |
| `track` | Track title. The web address is the slug of this title (`Getting started` becomes `getting-started`). To place the lesson on a track that already exists, use a title whose slug matches that track. An existing track's title is left as stored. |
| `module` | Module title, same rule as the track. |
| `title` | Lesson title. |
| `slug` | Lesson web address: lowercase letters, numbers, and hyphens, unique within the track. |
| `order` | Whole number, 0 or greater. Sets this lesson's position only. Other lessons are not reordered. |
| `status` | `draft` (hidden from staff) or `published` (visible). |
| `targets` | `sunny`, `bubbles`, and optionally `hub`. |
| `summary` | Optional. One line, at most 2,000 characters. Leave it out for none. |

Quote a value that would be ambiguous. The lesson body is markdown after the closing `---`.

`hub` is listed only when the lesson should also go to Leadership Hub. That step stays off until the repository secret `HUB_AI_TRAINING_ENABLED` is the exact string `true`, the Hub secrets are set, and the Hub's own training migration is already applied. Listing `hub` does not turn that step on.

## What the publisher will not do

- It will not update a lesson whose `source_path` is empty. That is a lesson from the app or an import, even when the slug matches.
- It will not rename an existing track or module.
- It will not delete a row, and it will not unpublish a lesson it did not create.
- Removing a file leaves the row in place. A maintainer who wants it gone removes it in the app.
- The path is the lesson's identity. Renaming the file creates a new lesson on the next publish and leaves the old row.

A lesson this publisher created is updated from the file on the next publish, including edits made later in the app.

## Check a file

```bash
node scripts/courses/publish.mjs --check
```

No database credentials are used.

## Prompt for Claude

Paste this when asking Claude Code to add a lesson:

```text
Create a new training lesson file in this repo.

1. Copy courses/examples/how-this-course-works.md to courses/<folder>/<lesson-slug>.md.
   The path uses lowercase letters, numbers, and hyphens, and is not under courses/examples/.
2. Set the frontmatter:
   - track: the track title. Its web address is the slug of that title. To add the lesson to a track that already exists, use a title whose slug matches that track. Do not rename an existing track.
   - module: the module title, with the same rule.
   - title: the lesson title.
   - slug: lowercase letters, numbers, and hyphens, unique within the track.
   - order: a whole number, 0 or greater. This lesson's position only.
   - status: draft or published. Use draft until staff should see it.
   - targets: sunny and bubbles, and hub only when the lesson should also be sent there.
3. Write the lesson in markdown below the frontmatter.
4. Do not edit a lesson that is not this file. Deleting the file later must not be described as deleting the saved lesson; the row stays.
5. Keep the path stable. The path identifies the lesson.
6. Do not put real employee names, email addresses, or customer details in the file.
7. Run: node scripts/courses/publish.mjs --check
```
