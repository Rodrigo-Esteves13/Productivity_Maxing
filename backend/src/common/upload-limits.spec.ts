import {
  ATTACHMENT_MAX_SIZE_BYTES,
  UPLOADS_PER_MINUTE,
  singleFileUpload,
} from './upload-limits';

describe('upload-limits', () => {
  it('singleFileUpload returns a usable interceptor (mixin)', () => {
    const Interceptor = singleFileUpload('file', ATTACHMENT_MAX_SIZE_BYTES);
    expect(typeof Interceptor).toBe('function');
  });

  it('upload constants are positive', () => {
    expect(ATTACHMENT_MAX_SIZE_BYTES).toBeGreaterThan(0);
    expect(UPLOADS_PER_MINUTE).toBeGreaterThan(0);
  });
});
