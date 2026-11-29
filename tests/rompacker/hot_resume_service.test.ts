import assert from 'node:assert/strict';
import test from 'node:test';
import { HotResumeService } from '../../ide/workbench/services/execution/hot_resume';

test('Hot Resume rejects before acquiring a machine or building edited sources', async () => {
	const service = new HotResumeService();
	assert.equal(service.acceptingRequests, false);
	const operation = service.resume('workbench');
	assert.equal((await operation.admission).status, 'not-admitted');
	const result = await operation.completion;
	assert.equal(result.status, 'rejected');
	assert.equal(result.applied, false);
	assert.equal(service.latestOperation, operation);
});
