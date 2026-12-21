import * as migration_20260421_104933 from './20260421_104933';
import * as migration_20261021_025305_intake_forms from './20261021_025305_intake_forms';
import * as migration_20261118_140000_staff_role from './20261118_140000_staff_role';
import * as migration_20261221_090000_training_videos from './20261221_090000_training_videos';
import * as migration_20261221_140000_training_video_files from './20261221_140000_training_video_files';

export const migrations = [
  {
    up: migration_20260421_104933.up,
    down: migration_20260421_104933.down,
    name: '20260421_104933',
  },
  {
    up: migration_20261021_025305_intake_forms.up,
    down: migration_20261021_025305_intake_forms.down,
    name: '20261021_025305_intake_forms'
  },
  {
    up: migration_20261118_140000_staff_role.up,
    down: migration_20261118_140000_staff_role.down,
    name: '20261118_140000_staff_role'
  },
  {
    up: migration_20261221_090000_training_videos.up,
    down: migration_20261221_090000_training_videos.down,
    name: '20261221_090000_training_videos'
  },
  {
    up: migration_20261221_140000_training_video_files.up,
    down: migration_20261221_140000_training_video_files.down,
    name: '20261221_140000_training_video_files'
  },
];
