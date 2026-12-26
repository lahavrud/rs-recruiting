"""Embedding vector width for the retired resume-matching engine.

Nothing computes or reads these columns any more; the only writes left clear
a candidate's vector (resume removal and the PII scrub). They are dropped in a
later migration. Fixed at the DB-column level by the migration — keep in lockstep
with ``settings.embedding_dim``. Defined once here and shared by the ``Job`` and
``CandidateProfile`` ``Vector`` columns so the width can't drift between them.
"""

from rs_shared.core.infrastructure.config import settings

EMBEDDING_DIM = settings.embedding_dim
