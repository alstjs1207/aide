import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { desktop } from './session.mjs'

desktop(
  'planning and policy · project records, menu order, compact window and return to workspace',
  async ({ button, click, connect, dimensions, done, ipc, page, state, text, write }) => {
    write('index.html', '<button>주문하기</button>')
    write('.aide/project.json', JSON.stringify({ format: 'aide', version: 1 }))
    write('.aide/planning/product.md', '# 주문 서비스 기획\n\n사용자가 주문을 완료합니다.')
    write('.aide/features/checkout.md', '# 결제 화면 명세\n\n실패한 결제는 다시 시도할 수 있습니다.')
    write('.aide/policies/retry.md', '# 결제 재시도 정책\n\n주문 번호는 한 번만 발급합니다.')
    write('.aide/policies/proposals/limit.md', '# 재시도 제한 제안\n\n재시도 횟수 제한을 검토합니다.')
    write('.aide/decisions/retry.md', '# 재시도 위치 결정\n\n결제 실패 화면에서 다시 시도합니다.')

    await connect('결제 흐름 점검')
    const p = await state()
    const added = await ipc('add', {
      project: p.id,
      screen: p.selected,
      title: '주문 완료 조건',
      condition: '결제가 성공하면 주문 완료 화면을 보여 줍니다.',
      status: 'build',
    })
    assert.ok(added.p.focus)
    const recorded = await ipc('record', {
      project: p.id,
      text: '결제 결과는 완료 화면에서 확인합니다.',
    })
    assert.equal(recorded.p.features[0].history[0].label, '기획에 결정을 저장했어요.')
    await page.reload()
    await page.locator('.workspace').waitFor()
    await dimensions(940, 658)
    await click('마일스톤')
    const nav = page.locator('.titlebar nav').getByRole('button')
    const labels = await nav.allTextContents()
    assert.deepEqual(labels.slice(labels.indexOf('마일스톤'), labels.indexOf('프로젝트 연결') + 1), [
      '마일스톤',
      '기획·정책',
      '프로젝트 연결',
    ])

    await click('기획·정책')
    const planning = page.getByRole('main', { name: '기획·정책' })
    await planning.getByRole('heading', { name: '기획·정책', exact: true }).waitFor()
    assert.equal(await button('기획·정책').getAttribute('aria-pressed'), 'true')
    await text('.configPage', '결제 흐름 점검')
    await planning.getByText('주문 서비스 기획', { exact: true }).click()
    await planning.getByText('사용자가 주문을 완료합니다.', { exact: true }).waitFor()

    for (const [tab, title, body] of [
      ['기능 명세', '결제 화면 명세', '실패한 결제는 다시 시도할 수 있습니다.'],
      ['운영 정책', '결제 재시도 정책', '주문 번호는 한 번만 발급합니다.'],
      ['의사결정 이력', '재시도 위치 결정', '결제 실패 화면에서 다시 시도합니다.'],
    ]) {
      await click(tab, planning)
      await planning.getByText(title, { exact: true }).click()
      await planning.getByText(body, { exact: true }).waitFor()
      if (tab === '기능 명세')
        await planning.getByRole('rowheader', { name: '주문 완료 조건' }).waitFor()
      if (tab === '운영 정책') {
        assert.equal(await planning.getByText('주문 서비스 기획', { exact: true }).count(), 0)
        assert.equal(await planning.getByText('등록된 운영 정책이 없어요.', { exact: true }).count(), 0)
        await planning.getByRole('heading', { name: '제안', exact: true }).waitFor()
        await planning.getByText('재시도 제한 제안', { exact: true }).waitFor()
      }
      if (tab === '의사결정 이력') {
        await planning.getByText('결제 결과는 완료 화면에서 확인합니다.', { exact: true }).waitFor()
      }
    }

    const bounds = await button('프로젝트 연결').boundingBox()
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 940)
    await click('작업 공간으로', planning)
    await done()
    assert.equal(await button('마일스톤').getAttribute('aria-pressed'), 'true')
  },
)

desktop(
  'planning and policy · general plans, proposals and private files are excluded from active policy',
  async ({ button, click, connect, file, ipc, page, root, state, write }) => {
    write('index.html', '<button>저장</button>')
    write('.aide/project.json', JSON.stringify({ format: 'aide', version: 1 }))
    write('.aide/planning/product.md', '# 출시 대상 기획\n\n첫 출시의 대상은 신규 주문 고객입니다.')
    write('.aide/policies/proposals/draft.md', '# 보존 기간 제안\n\n기록 보존 기간을 검토합니다.')
    write('.aide/agents/private.md', '# 개인 실행 내역')
    write('.aide/policies/.private.md', '# 숨김 파일')
    const outside = path.join(root, 'outside.md')
    fs.writeFileSync(outside, '# 외부 파일')
    fs.symlinkSync(outside, file('.aide/policies/link.md'))
    fs.linkSync(outside, file('.aide/policies/hardlink.md'))

    await connect()
    const p = await state()
    const result = await ipc('planningDocuments', { project: p.id, file: outside })
    assert.deepEqual(result.documents.policies, [])
    assert.deepEqual(
      result.documents.planning.map(({ title }) => title),
      ['출시 대상 기획'],
    )
    assert.deepEqual(
      result.documents.proposals.map(({ title }) => title),
      ['보존 기간 제안'],
    )
    assert.doesNotMatch(JSON.stringify(result), /개인 실행 내역|외부 파일|숨김 파일/)
    await click('기획·정책')
    const planning = page.getByRole('main', { name: '기획·정책' })
    await planning.getByText('출시 대상 기획', { exact: true }).click()
    await planning.getByText('첫 출시의 대상은 신규 주문 고객입니다.', { exact: true }).waitFor()
    await click('운영 정책', planning)
    await planning.getByText('등록된 운영 정책이 없어요.', { exact: true }).waitFor()
    await planning.getByText('보존 기간 제안', { exact: true }).waitFor()
    assert.equal(await planning.getByText('출시 대상 기획', { exact: true }).count(), 0)
    assert.equal(await button('외부 파일').count(), 0)
  },
)
