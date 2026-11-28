-- B-23: uma sessao de estudo ativa por utilizador (indice parcial, fora do schema.prisma).
CREATE UNIQUE INDEX "study_session_one_active" ON "StudySession"("userId") WHERE "endedAt" IS NULL;
