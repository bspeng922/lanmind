import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expandQuickCapture, parseLocalQuickCapture } from './quickCapture';
import { heuristicParseTask } from './quickParseHeuristic';

const now = new Date(2026, 11, 4, 7);
const parse = (input: string) => parseLocalQuickCapture(input, [], [], now);

test('pairs times and tasks in order and inherits the shared date', () => {
  const result = parse('今天10点和12点分别提醒一下我起来走走和去吃饭');
  assert.ok(result && 'tasks' in result);
  assert.deepEqual(result.tasks.map(({ title, reminderTime }) => [title, reminderTime]), [
    ['起来走走', '2026-12-04T10:00'],
    ['去吃饭', '2026-12-04T12:00'],
  ]);
  assert.deepEqual(parse('今天10点和12点分别提醒我起来走走'), { error: 'clarify' });
});

test('splits successive timed reminders with repeated or inherited dates', () => {
  for (const time of ['9.49', '明天早上 9:49']) {
    const result = parse(`拟态决赛支撑 明天早上8:59 喊我开启授权，${time}喊我关闭授权`);
    assert.ok(result && 'tasks' in result, time);
    assert.deepEqual(result.tasks.map(({ title, dueDate, reminderTime }) => [title, dueDate, reminderTime]), [
      ['拟态决赛支撑 开启授权', '2026-12-05T08:59', '2026-12-05T08:59'],
      ['拟态决赛支撑 关闭授权', '2026-12-05T09:49', '2026-12-05T09:49'],
    ]);
  }
});

test('retains reminder text and uses the latest stated date and period', () => {
  const result = parse('明天上午8点提醒我查看版本2.10，核对记录；后天下午3点叫我复查，4点喊我提交');
  assert.ok(result && 'tasks' in result);
  assert.deepEqual(result.tasks.map(({ title, reminderTime }) => [title, reminderTime]), [
    ['查看版本2.10 核对记录', '2026-12-05T08:00'],
    ['复查', '2026-12-06T15:00'],
    ['提交', '2026-12-06T16:00'],
  ]);
  assert.deepEqual(parse('明天上午8点提醒我查看，9.79喊我提交'), { error: 'clarify' });
  assert.deepEqual(parse('明天上午8点提醒我查看，9.49喊我'), { error: 'clarify' });
});

test('expands hourly reminders by actual minute, inside both range boundaries', () => {
  const result = parse('今天8点50到21点，每个整点的49分提醒我删除授权，每个整点的59分提醒我增加下一场授权');
  assert.ok(result && 'tasks' in result);
  const expected = [['增加下一场授权', '2026-12-04T08:59']];
  for (let hour = 9; hour <= 20; hour++) {
    const prefix = `2026-12-04T${String(hour).padStart(2, '0')}`;
    expected.push(['删除授权', `${prefix}:49`], ['增加下一场授权', `${prefix}:59`]);
  }
  assert.deepEqual(result.tasks.map(({ title, reminderTime }) => [title, reminderTime]), expected);
  assert.ok(result.tasks.every((task) => task.dueDate === task.reminderTime && task.recurrence === 'none'));
  assert.deepEqual(parse('今天8点50到8点58，每小时49分提醒我喝水'), { error: 'emptyRange' });
  assert.deepEqual(parse('今天9点到8点，每小时49分提醒我喝水'), { error: 'clarify' });
  assert.deepEqual(parse('今天8点到9点，每小时60分提醒我喝水'), { error: 'clarify' });
});

test('expands a structured window across midnight and includes matching endpoints', () => {
  const result = expandQuickCapture({
    needsClarification: false,
    tasks: [],
    hourlyReminders: [{
      task: heuristicParseTask('Check in', [], [], now),
      startsAt: '2026-12-04T23:10',
      endsAt: '2026-12-05T01:10',
      minute: 10,
    }],
  });
  assert.ok('tasks' in result);
  assert.deepEqual(result.tasks.map((task) => task.reminderTime), [
    '2026-12-04T23:10', '2026-12-05T00:10', '2026-12-05T01:10',
  ]);
});

test('parses line-separated tasks while leaving regular single inputs to the single-task parser', () => {
  assert.equal(parse('和同事分别确认各自的日程'), null);
  const result = parse('今天10点起来走走\n今天12点去吃饭');
  assert.ok(result && 'tasks' in result);
  assert.deepEqual(result.tasks.map(({ title }) => title), ['起来走走', '去吃饭']);
});
