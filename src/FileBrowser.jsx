import React, { useState } from 'react'
import { ChevronRight, FileCode2, Folder, Files } from 'lucide-react'
import { Dialog, Nothing, useDesk } from './ui'
import { codeTypes, fileType } from './graphModel.mjs'

export function FileBrowser({ mod, close, choose }) {
  const { p } = useDesk()
  const all = Object.keys(p.scan.files)
  const folders = new Map()
  const folderOf = (file) => (file.includes('/') ? file.split('/')[0] : '')
  for (const file of all) {
    const path = folderOf(file)
    folders.set(path, (folders.get(path) || 0) + 1)
  }
  const [selected, set] = useState(null)
  const [mode, filter] = useState('all')
  const [query, search] = useState('')
  const results = all.filter(
    (file) =>
      (selected === null || folderOf(file) === selected) &&
      file.toLowerCase().includes(query.trim().toLowerCase()) &&
      (mode === 'all' || mod.owner.has(file) === (mode === 'linked')),
  )
  return (
    <Dialog wide title="프로젝트 파일" close={close}>
      <div className="modalContent overflow sourceList">
        <p>
          분석한 {all.length}개 파일에서 직접 참조 {mod.count}건을 찾았어요. 그래프는 연결된 파일을
          폴더와 종류로 나누고 코드가 많으면 참조가 많은 파일을 중심으로 묶어요.
        </p>
        <div className="sourceControls" data-filter>
          <input
            placeholder="프로젝트 파일 검색"
            type="search"
            autoFocus
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select aria-label="참조 필터" value={mode} onChange={(e) => filter(e.target.value)}>
            <option value="all">모든 파일</option>
            <option value="linked">연결 있음 ({mod.owner.size})</option>
            <option value="isolated">직접 참조 없음 ({mod.other.length})</option>
          </select>
        </div>
        <div className="sourceSplit">
          <div className="overflow">
            <button onClick={() => set(null)} aria-pressed={selected === null}>
              <Files size={15} />
              전체 폴더<small>{all.length}</small>
            </button>
            {[...folders]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([path, n]) => (
                <button key={path} aria-pressed={path === selected} onClick={() => set(path)}>
                  <Folder size={15} />
                  <span>{path || '루트'}</span>
                  <small>{n}</small>
                </button>
              ))}
          </div>
          <div className="overflow" key={JSON.stringify([query, mode, selected])}>
            <b>파일 {results.length}개</b>
            {results.map((path) => (
              <button key={path} onClick={() => choose(path)} title={path}>
                <FileCode2 size={14} />
                <span>{path}</span>
                <small>{codeTypes[fileType(path, p.scan.files)]}</small>
                <ChevronRight size={12} />
              </button>
            ))}
            {!results.length &&
              (all.length ? (
                <Nothing
                  label={query.trim() ? '검색어와 필터 지우기' : '필터 지우기'}
                  act={() => {
                    search('')
                    filter('all')
                    set(null)
                  }}
                >
                  {query.trim() ? '‘' + query.trim() + '’와 일치하는 파일이 없어요. ' : ''}
                  {selected !== null || mode !== 'all'
                    ? '선택한 폴더나 참조 필터에 맞는 파일만 찾고 있어요.'
                    : '파일 이름이나 폴더의 일부만 입력해 보세요.'}
                </Nothing>
              ) : (
                <Nothing label="닫기" act={close}>
                  분석한 파일이 없어요. 폴더에 소스를 추가한 뒤 다시 분석하세요.
                </Nothing>
              ))}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
