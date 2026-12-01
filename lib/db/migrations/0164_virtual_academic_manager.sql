-- "Virtual Academic Manager": runs the teaching side for online students across all branches. Same permissions as
-- Academic Manager but noBranch (works across all centres), can access any trainer and take classes when a batch is
-- running. Also gets staff:attendance to see the Staff Attendance page.
INSERT INTO roles (key, name, description, kind, locked, permissions, is_system, no_branch)
VALUES ('virtual_academic_manager', 'Virtual Academic Manager',
  'Runs the teaching side for online students across all branches: courses, batches and their trainers, attendance, tests, syllabus and notes; requests certificates and internship letters; can access trainers at any centre and take classes when a batch is running.',
  'staff', false,
  ARRAY[
    'announcement:create', 'announcement:delete', 'announcement:read',
    'assessment:approve', 'assessment:create', 'assessment:delete', 'assessment:read',
    'attendance:create', 'attendance:import', 'attendance:read', 'attendance:update',
    'batch:all', 'batch:create', 'batch:delete', 'batch:import', 'batch:members', 'batch:online', 'batch:read', 'batch:trainer', 'batch:update',
    'catalog:create', 'catalog:export', 'catalog:import', 'catalog:read', 'catalog:update',
    'certificate:create', 'certificate:export', 'certificate:read',
    'certdesign:read', 'certdesign:update',
    'document:read',
    'event:create', 'event:delete', 'event:export', 'event:read', 'event:update',
    'helpdesk:read', 'helpdesk:update',
    'internship:create', 'internship:read', 'internship:update',
    'printing:read',
    'registration:complete', 'registration:export', 'registration:read',
    'report:export', 'report:read',
    'share:approve', 'share:assign', 'share:create', 'share:delete', 'share:read',
    'staff:attendance',
    'teaching:create', 'teaching:delete', 'teaching:read',
    'transfer:assign', 'transfer:export', 'transfer:read'
  ]::text[], true, true)
ON CONFLICT (key) DO NOTHING;
