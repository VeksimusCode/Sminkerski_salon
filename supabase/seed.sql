begin;
insert into avelune.workspaces (id, kind)
values ('00000000-0000-4000-8000-000000000001', 'template');

insert into avelune.services (workspace_id, slug, name, description, price, duration, priority)
select '00000000-0000-4000-8000-000000000001', data.*
from (values
  ('dnevna-sminka', 'Dnevna šminka', 'Svež ten, blagi akcenti i lagan finiš za dnevne prilike.', 4500, 45, 1),
  ('vecernja-sminka', 'Večernja šminka', 'Definisan pogled i dugotrajan finiš za večernje događaje.', 5500, 60, 2),
  ('sminka-za-fotografisanje', 'Šminka za fotografisanje', 'Izgled prilagođen kadru, svetlu i karakteru snimanja.', 6500, 75, 3),
  ('probna-sminka-za-mlade', 'Probna šminka za mlade', 'Zajedno biramo tonove i intenzitet uoči dana venčanja.', 6000, 90, 4),
  ('sminka-za-mlade', 'Šminka za mlade', 'Pažljivo pripremljen ten i finiš prilagođen celodnevnom nošenju.', 9000, 90, 5)
) as data(slug, name, description, price, duration, priority);

insert into avelune.weekly_intervals (workspace_id, weekday, start_min, end_min)
select '00000000-0000-4000-8000-000000000001', data.*
from (values (2,600,1080), (3,600,1080), (4,600,1080), (5,600,1080),
  (6,540,780), (6,900,1080), (7,540,780), (7,900,1080)) as data(weekday, start_min, end_min);
commit;
