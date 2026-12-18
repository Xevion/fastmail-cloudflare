default:
    @just --list

check:
    bun run check

test:
    bun test

format:
    bun run format

start *args:
    bun run src/index.ts {{args}}
