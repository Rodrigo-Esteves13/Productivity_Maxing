-- B-31: nome unico (sem maiusculas) nas Areas oficiais (indice parcial, fora do schema.prisma).
CREATE UNIQUE INDEX "area_official_name_unique" ON "Area"(lower("name")) WHERE "ownerId" IS NULL;
