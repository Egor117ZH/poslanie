import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCENARIOS, CATEGORIES, SCHEMES, sampleDraft, createDraft, newScene,
  validateDraft, moveScene, duplicateScene, toUtc, matchesAnswer, draftAssets,
} from '../site/scenarios.mjs';

test('all twelve examples are complete and distributed across four occasions', () => {
  assert.equal(Object.keys(SCENARIOS).length, 12);
  for (const {id} of CATEGORIES) {
    const scenarios = Object.values(SCENARIOS).filter(scenario => scenario.category === id);
    assert.equal(scenarios.length, 3);
    for (const scenario of scenarios) {
      const draft = sampleDraft(scenario.id);
      assert.deepEqual(validateDraft(draft), []);
      assert.equal(draft.scenes.at(-1).type, 'finale');
    }
  }
});

test('preset drafts and duplicates have independent fields and identifiers', () => {
  const first = createDraft('love-film');
  const second = createDraft('love-film');
  const chapters = first.scenes.find(scene => scene.type === 'chapter');
  chapters.props.items[0].title = 'Изменённая глава';
  assert.notEqual(chapters.props.items[0].title, second.scenes.find(scene => scene.type === 'chapter').props.items[0].title);
  const duplicate = duplicateScene(chapters);
  assert.notEqual(duplicate.id, chapters.id);
  assert.notEqual(duplicate.props.items[0].id, chapters.props.items[0].id);
  assert.deepEqual(duplicate.props.items.map(item => item.title), chapters.props.items.map(item => item.title));
});

test('custom schemes give a valid starting order and moving a scene keeps the finale last', () => {
  for (const scheme of SCHEMES) {
    const draft = createDraft('custom', scheme.id);
    assert.ok(draft.scenes.length >= 2);
    assert.equal(draft.scenes.at(-1).type, 'finale');
  }
  const draft = createDraft('custom', 'story');
  const [opening, chapter, letter, finale] = draft.scenes;
  assert.equal(moveScene(draft.scenes, 1, 2), true);
  assert.deepEqual(draft.scenes.map(s => s.id), [opening.id, letter.id, chapter.id, finale.id]);
  assert.equal(moveScene(draft.scenes, 2, 3), false);
  assert.equal(moveScene(draft.scenes, 0, 1), false);
});

test('validation rejects too many scenes, a missing finale, bad media references and invalid dates', () => {
  const draft = sampleDraft('newyear-countdown');
  draft.scenes[1].props.localTime = '2026-03-29T02:30';
  draft.scenes[1].props.timeZone = 'Europe/Berlin';
  assert.ok(validateDraft(draft).some(issue => issue.sceneId === draft.scenes[1].id));
  const film = sampleDraft('love-film');
  film.scenes[0].props.photo = 'https://example.org/private.png';
  assert.ok(validateDraft(film).some(issue => issue.sceneId === film.scenes[0].id));
  film.scenes.pop();
  film.scenes.push(...Array.from({length: 12}, () => newScene('letter')));
  assert.ok(validateDraft(film).length >= 2);
  assert.throws(() => newScene('__proto__'));
});

test('time conversion handles offsets, daylight-saving gaps and repeated hours', () => {
  assert.equal(toUtc('2026-12-31T23:30', 'Europe/Samara'), '2026-12-31T19:30:00.000Z');
  assert.equal(toUtc('2026-03-29T02:30', 'Europe/Berlin'), null);
  assert.equal(toUtc('2026-10-25T02:30', 'Europe/Berlin'), null);
  assert.equal(toUtc('2026-02-31T12:00', 'UTC'), null);
});

test('riddles match selected IDs and normalize written alternatives', () => {
  const scene = sampleDraft('love-quest').scenes.find(item => item.type === 'riddle');
  const options = scene.props.items[0].options;
  assert.equal(matchesAnswer(scene.props.items[0], options.find(option => option.correct).id), true);
  assert.equal(matchesAnswer(scene.props.items[0], 'неизвестный вариант'), false);
  assert.equal(matchesAnswer({mode:'text', answers:'ёлка / зимний лес'}, '  ЗИМНИЙ    ЛЕС  '), true);
});

test('storage sees only media identifiers referenced by the draft', () => {
  const draft = sampleDraft('love-film');
  draft.musicAssetId = 'asset-track';
  draft.scenes[0].props.photo = 'asset-frame';
  draft.scenes[1].props.items[0].photo = 'asset-frame';
  assert.deepEqual([...draftAssets(draft)].sort(), ['asset-frame', 'asset-track']);
});
