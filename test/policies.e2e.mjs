import { desktop } from './session.mjs'
import assert from 'node:assert/strict'
desktop(
  'code policies · pricing, language annotations, source references and stale data',
  async ({ page, project, write, cli, click, picker, state, text }) => {
    const source = `<meta charset="utf-8"><title>요금제</title>
 <h1>멤버십</h1><button id="base">기본</button><button id="pro">프로</button><output></output>
 <script>
 const tiers=[{label:'기본',fee:2000,users:1},{label:'프로',fee:5000,users:4}]
 document.querySelectorAll('button').forEach((btn,i)=>btn.onclick=()=>document.querySelector('output').textContent=tiers[i].fee+'원 / '+tiers[i].users+'명')
 </script>`
    write('index.html', source)
    cli.set({
      answer: {
        goal: '요금제 선택',
        reply: '선택 결과 확인',
        scenes: [{ ref: 'V1', title: '요금제' }],
        features: [
          {
            title: '가격 표시',
            condition: '요금 선택 화면에 기본이 표시된다',
            check: '기본 버튼 확인',
            screen: 'V1',
            target: '#base',
            reason: '가격표',
            support: 'direct',
            evidence: 'S1',
            trace: '',
            expect: [],
            missingUI: '',
          },
        ],
        policies: [
          {
            table: 'P1',
            screen: 'V1',
            title: '이용료와 인원',
            rule: '요금제마다 이용료와 최대 인원이 다르다.',
            targets: [],
            fields: [
              { key: 'fee', label: '이용료(원)' },
              { key: 'users', label: '인원(명)' },
            ],
            evidence: ['S1'],
          },
        ],
      },
    })
    await picker(project)
    await click('프로젝트 연결')
    await click('폴더 추가')
    await click('폴더 선택')
    await page.locator('.autoSummary').waitFor({ timeout: 25000 })
    const p = await state()
    assert.equal(p.automation.policies.count, 2)
    assert.equal(p.features.length, 1)
    assert.ok(cli.last().raw.includes('policyTables'))
    await click('현재 화면')
    await click('영역 선택 프로')
    await click('기획 보기')
    await text('.screenPlans > article', '이용료(원) 5000 · 인원(명) 4')
    await text('.screenPlans > article .policySource', '실행 미확인')
    await click('기획·정책')
    await click('운영 정책')
    await text('.policyHeading', '코드에서 찾은 정책 2건')
    await page.locator('.planningDocument summary').filter({ hasText: '이용료와 인원 · 기본' }).click()
    await text('.planningDocument', '이용료(원) 2000')
    await click('작업 공간으로')
    write('index.html', source.replace('5000', '6000'))
    await click('변경 사항 분석')
    await page.locator('.toast.bad').waitFor({ state: 'hidden' })
    await click('기획·정책')
    await click('운영 정책')
    await page.locator('.planningDocument summary').filter({ hasText: '이용료와 인원 · 프로' }).click()
    await text('.planningDocument[open] .policySource', '이전 코드 기준')
  },
)
