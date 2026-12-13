import * as THREE from './three.module.js';
import {createNoteStore} from './note-store.js';
import {release,releases} from './release.js';
import {project} from '../project.js';

export function attachNotes({canvas, camera, markers, targets, saveView, restoreView, render}) {
  const get = id => document.getElementById(id);
  const mark = get('mark');
  const dialog = get('note-dialog');
  const field = get('note-text');
  const copy = get('copy-notes');
  const section = document.querySelector('.feedback');
  const {patternRevision} = section.dataset;
  const noteStore = createNoteStore(project.id, release, {
    previous: releases.slice(1),
    valid: note => typeof note?.text === 'string' && typeof note.target === 'string' &&
      Array.isArray(note.vertices) && note.vertices.length === 3 && note.vertices.every(Number.isInteger) &&
      Array.isArray(note.weights) && note.weights.length === 3 && note.weights.every(Number.isFinite) &&
      Array.isArray(note.paper) && note.paper.length === 2 && note.paper.every(Number.isFinite) && note.view
  });
  const notes = noteStore.read();

  const ray = new THREE.Raycaster();
  const dot = new THREE.SphereGeometry(3.5, 12, 8);
  const orange = new THREE.MeshBasicMaterial({color: 0xfe8135, depthTest: false});
  let draft;
  let manualBatch;
  let copying = false;

  function setMark(on) {
    mark.setAttribute('aria-pressed', String(on));
    canvas.classList.toggle('marking', on);
    if (on) canvas.focus({preventScroll: true});
  }

  function persist() {
    if (noteStore.write(notes)) return true;
    get('copy-status').textContent = '此浏览器无法保存标注，刷新前请复制反馈。';
    return false;
  }

  function showHistory() {
    let count = 0;
    for (const {version, items} of noteStore.history()) {
      const group = document.createElement('section');
      const title = document.createElement('h3');
      title.textContent = version.label + ' · ' + items.length + ' 条';
      const list = document.createElement('ul');
      for (const note of items) {
        const row = document.createElement('li');
        const name = document.createElement('b');
        name.textContent = note.panel;
        const message = document.createElement('p');
        message.textContent = note.text;
        row.append(name, message);
        list.append(row);
      }
      group.append(title, list);
      get('history-list').append(group);
      count += items.length;
    }
    get('history-count').textContent = count + ' 条';
    get('notes-history').hidden = !count;
  }

  function showList() {
    get('notes').replaceChildren(...notes.map(note => {
      const row = document.createElement('li');
      const name = document.createElement('b');
      name.textContent = note.panel;
      const status = document.createElement('span');
      status.className = 'copy-state';
      status.textContent = note.copied ? '已复制' : '待复制';
      name.append(status);
      const message = document.createElement('p');
      message.textContent = note.text;
      const actions = document.createElement('div');
      actions.className = 'note-actions';
      const locate = document.createElement('button');
      locate.type = 'button';
      locate.textContent = '定位';
      locate.addEventListener('click', () => {
        restoreView(note.view);
        canvas.scrollIntoView({block: 'center'});
      });
      actions.append(locate);
      if (note.copied) {
        const queue = document.createElement('button');
        queue.type = 'button';
        queue.textContent = '再次加入待复制';
        queue.addEventListener('click', () => {
          note.copied = false;
          persist();
          showList();
        });
        actions.append(queue);
      }
      row.append(name, message, actions);
      return row;
    }));
    const pending = notes.filter(note => !note.copied).length;
    get('review-count').textContent = pending + ' 条待复制';
    get('notes-empty').hidden = notes.length > 0;
    copy.disabled = copying || !pending;
  }

  function refresh() {
    markers.clear();
    for (const note of notes) {
      const target = targets.get(note.target);
      if (!target) continue;
      const position = target.mesh.geometry.attributes.position;
      if (note.vertices.some(index => index < 0 || index >= position.count)) continue;
      const marker = new THREE.Mesh(dot, orange);
      const vertex = new THREE.Vector3();
      note.vertices.forEach((index, i) => {
        marker.position.addScaledVector(vertex.fromBufferAttribute(position, index), note.weights[i]);
      });
      marker.renderOrder = 2;
      markers.add(marker);
    }
  }

  function paperLocation(target, vertices, weights) {
    const coords = target.mesh.geometry.attributes.paper;
    const paper = vertices.reduce(([x,y],index,i) => [
      x + coords.getX(index) * weights[i], y + coords.getY(index) * weights[i]
    ], [0,0]);
    return paper.map(value => Math.round(value * 10) / 10);
  }

  function pick(event) {
    if (mark.getAttribute('aria-pressed') !== 'true') return;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2
    ), camera);
    const hit = ray.intersectObjects(Array.from(targets.values(), target => target.mesh), false)[0];
    if (!hit?.face) return;
    const target = targets.get(hit.object.userData.noteKey);
    const position = hit.object.geometry.attributes.position;
    const vertices = [hit.face.a, hit.face.b, hit.face.c];
    const points = vertices.map(index => new THREE.Vector3().fromBufferAttribute(position, index));
    const weights = THREE.Triangle.getBarycoord(hit.point, ...points, new THREE.Vector3()).toArray();
    draft = {
      target: hit.object.userData.noteKey, panel: target.label, vertices, weights,
      paper: paperLocation(target, vertices, weights), view: saveView()
    };
    get('note-title').textContent = target.label + ' · 试穿标注';
    field.value = '';
    dialog.showModal();
    field.focus();
  }

  mark.addEventListener('click', () => setMark(mark.getAttribute('aria-pressed') !== 'true'));
  get('note-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { draft = undefined; });
  get('note-save').addEventListener('click', () => {
    const message = field.value.trim();
    if (!draft || !message) { field.focus(); return; }
    notes.push({...draft, text: message, copied: false, version: release.label, revision: release.id});
    persist();
    showList();
    refresh();
    render();
    setMark(false);
    dialog.close();
  });

  function copied(batch) {
    manualBatch = undefined;
    batch.forEach(note => { note.copied = true; });
    get('copy-manual').hidden = true;
    if (persist()) get('copy-status').textContent = '已复制 ' + batch.length + ' 条反馈。';
    showList();
  }

  const manual = get('copy-text');
  manual.addEventListener('copy', () => {
    const batch = manualBatch;
    if (batch && manual.selectionStart === 0 && manual.selectionEnd === manual.value.length) {
      setTimeout(() => { if (manualBatch === batch) copied(batch); }, 0);
    }
  });
  copy.addEventListener('click', async () => {
    const batch = notes.filter(note => !note.copied);
    if (copying || !batch.length) return;
    copying = true;
    showList();
    const lines = batch.map((note, i) => {
      const {pose, light, detail, yaw, pitch, mannequinLabel, source} = note.view;
      const angle = radians => Math.round(radians * 180 / Math.PI);
      const context = [pose === 'lift' ? '轻抬臂' : '自然垂臂', light === 'collar' ? '领口侧光' : '试衣柔光'];
      if (source==='blender') context.push('Blender 离线对照');
      if (mannequinLabel) context.push('人台 '+mannequinLabel);
      if (detail) context.push('领口近看');
      context.push(`视角 ${angle(yaw)}°/${angle(pitch)}°`);
      const target=targets.get(note.target);
      const paper=target && note.vertices.every(index=>index>=0 && index<target.mesh.geometry.attributes.paper.count)
        ? paperLocation(target,note.vertices,note.weights) : note.paper;
      return `${i + 1}. ${note.panel} (${paper.join(', ')}) [${context.join('，')}]：${note.text.replace(/\r?\n/g, '\n   ')}`;
    });
    const text = [
      `${project.feedbackTitle} ${release.label} 试穿反馈`,
      `纸样 ${patternRevision} · 试穿 ${release.id} · 纸样坐标 mm`, '', ...lines
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      copied(batch);
    } catch {
      manualBatch = batch;
      manual.value = text;
      get('copy-manual').hidden = false;
      manual.focus();
      manual.select();
      get('copy-status').textContent = '反馈文本已选中，可手动复制。';
    } finally {
      copying = false;
      showList();
    }
  });

  mark.disabled = false;
  showList();
  showHistory();
  return {pick, refresh, reset: () => setMark(false)};
}
