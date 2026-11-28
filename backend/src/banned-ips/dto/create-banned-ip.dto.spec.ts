import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { BAN_DURATIONS } from '../banned-ips.constants';
import { CreateBannedIpDto } from './create-banned-ip.dto';

const failedFields = (body: object) =>
  validateSync(plainToInstance(CreateBannedIpDto, body)).map((e) => e.property);

describe('CreateBannedIpDto', () => {
  it('accepts no duration (permanent) and every named preset', () => {
    expect(failedFields({ ip: '1.1.1.1' })).toEqual([]);
    for (const duration of BAN_DURATIONS) {
      expect(failedFields({ ip: '1.1.1.1', duration })).toEqual([]);
    }
  });

  it.each(['FOREVER', '3600000', 3600000, -1, 'toString', ''])(
    'rejects the duration %p',
    (duration) => {
      expect(failedFields({ ip: '1.1.1.1', duration })).toEqual(['duration']);
    },
  );
});
