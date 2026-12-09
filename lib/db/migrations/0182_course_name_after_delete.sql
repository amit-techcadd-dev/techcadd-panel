-- A course in the Recycle Bin no longer holds its name: a new course with the same name can be added in its category.
DROP INDEX IF EXISTS "courses_dept_title_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "courses_dept_title_uq" ON "courses" USING btree ("department_id","title") WHERE deleted_at IS NULL;
