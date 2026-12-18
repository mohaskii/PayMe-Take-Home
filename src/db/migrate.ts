import { sql } from './client.ts'

export const runMigrations = async () => {
  await sql`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `

  const migrationsDir = new URL('./migrations/', import.meta.url)
  const files: string[] = []
  for await (const entry of Deno.readDir(migrationsDir)) {
    if (entry.isFile && entry.name.endsWith('.sql')) {
      files.push(entry.name)
    }
  }
  files.sort()

  for (const filename of files) {
    const existing = await sql<{ filename: string }[]>`
      SELECT filename FROM schema_migrations WHERE filename = ${filename}
    `
    if (existing.length > 0) continue

    const query = await Deno.readTextFile(new URL(filename, migrationsDir))
    await sql.begin(async (tx) => {
      await tx.unsafe(query)
      await tx`
        INSERT INTO schema_migrations (filename) VALUES (${filename})
      `
    })
    console.log(`Applied migration: ${filename}`)
  }
}

if (import.meta.main) {
  try {
    await runMigrations()
  } finally {
    await sql.end()
  }
}
