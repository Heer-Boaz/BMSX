# Exact M17 source and evidence snapshot

The inventory identifies the exact previously delivered source ZIP and every preserved file.
Files copied into `original-source/` came from that ZIP, never from a concurrently edited tree.
Unchanged source entries point to hash-verified files in an older immutable snapshot; use
`archived_path` for every inventory entry. The five compact evidence files are preserved whole.
The selected boundary checkpoint pairs remain at their original paths and are not duplicated.

This is historical evidence. It does not claim that earlier execution tests pass with changed code.
