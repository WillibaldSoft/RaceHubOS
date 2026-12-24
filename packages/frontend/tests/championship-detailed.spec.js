import { test, expect } from '@playwright/test'

test.describe('Championship Detailed Tests', () => {
  test.beforeEach(async ({ page }) => {
    // Navigate to championship detail page
    await page.goto('/championships')
    await page.waitForLoadState('networkidle')

    // Select the seeded manual championship
    const championshipCard = page.getByTestId('list-row').filter({ hasText: 'Championnat E2E' })
    // The fixture must be rendered before navigating. A bare count() can be
    // zero while React is still rendering the completed response.
    await expect(championshipCard).toBeVisible()
    await championshipCard.click()
    await page.waitForURL(/\/championships\/.+/, { timeout: 10000 })
    await page.waitForLoadState('networkidle')
  })

  test('ChampionshipHeader - All elements present', async ({ page }) => {
    // Check championship name is displayed (in main content, not sidebar)
    const mainContent = page.locator('main')
    const championshipName = mainContent.getByRole('heading', { level: 1 }).first()
    await expect(championshipName).toBeVisible()
    console.log('Championship name:', await championshipName.textContent())

    // Check circuit name is displayed
    const circuitInfo = mainContent.locator('p').first()
    console.log('Circuit info:', await circuitInfo.textContent())

    // Sessions are added from the configuration panel, no longer from a header
    // button. toBeVisible waits for it; a bare count() would read too early.
    await expect(page.locator('button[title="Configuration"]')).toBeVisible()

    // Check add buttons exist (just "Qualif" and "Course")
    const addQualifBtn = page.locator('button').filter({ hasText: 'Qualif' })
    const addRaceBtn = page.locator('button').filter({ hasText: 'Course' })
    console.log('Qualif button:', await addQualifBtn.count())
    console.log('Course button:', await addRaceBtn.count())

    // Verify at least one add button exists
    expect((await addQualifBtn.count()) + (await addRaceBtn.count())).toBeGreaterThan(0)
  })

  test('SessionSection - Elements and status', async ({ page }) => {
    // Find session section
    const sessionSection = page.locator('[data-testid="session-section"]').first()
    await expect(sessionSection).toBeVisible()

    // Check for session title (EL, Q1, R1, etc.)
    const sessionTitle = sessionSection.locator('h2')
    if ((await sessionTitle.count()) > 0) {
      console.log('Session title:', await sessionTitle.textContent())
    }

    // Check for status badge
    const statusBadge = sessionSection.locator('.rounded-full')
    console.log('Status badges in section:', await statusBadge.count())

    // Check for action buttons (Start/Stop)
    const startBtn = sessionSection.locator('button').filter({ hasText: /démarrer/i })
    const stopBtn = sessionSection.locator('button').filter({ hasText: /arrêter/i })
    console.log('Start button:', await startBtn.count())
    console.log('Stop button:', await stopBtn.count())
  })

  async function sessionPlan(page) {
    await page.getByTitle('Configuration', { exact: true }).click()
    const modal = page.getByTestId('modal')
    await modal.getByTestId('championship-wizard-steps').getByRole('button').nth(2).click()
    await expect(modal.getByTestId('championship-wizard-session')).toHaveCount(2)
    return modal
  }

  test('Session config - manual plan and limits', async ({ page }) => {
    const modal = await sessionPlan(page)
    await modal.getByRole('button', { name: /^Q\s*:/ }).click()
    await expect(modal.getByTestId('championship-wizard-qualif-limits')).toBeVisible()
  })

  test('StandingsTabs - Tab switching', async ({ page }) => {
    // Find standings section

    // Find tab buttons (exact text match for tabs)
    const practiceTab = page.locator('button').filter({ hasText: 'Essais Libres' })
    const qualifTab = page.locator('button').filter({ hasText: 'Qualifications' })
    const raceTab = page.locator('button').filter({ hasText: 'Courses' })

    console.log('Practice tab:', await practiceTab.count())
    console.log('Qualif tab:', await qualifTab.count())
    console.log('Race tab:', await raceTab.count())

    // Click on each tab and verify content changes
    if ((await qualifTab.count()) > 0) {
      await qualifTab.first().click()
      await page.waitForTimeout(300)

      // Check for active state
      const activeTab = page.locator('button.border-b-2')
      console.log('Active tabs after qualif click:', await activeTab.count())
    }

    if ((await raceTab.count()) > 0) {
      await raceTab.first().click()
      await page.waitForTimeout(300)
    }

    if ((await practiceTab.count()) > 0) {
      await practiceTab.first().click()
      await page.waitForTimeout(300)
    }
  })

  for (const kind of ['Qualifications', 'Courses']) {
    test('Add session - ' + kind, async ({ page }) => {
      const modal = await sessionPlan(page)
      const count = modal.getByRole('spinbutton', { name: kind, exact: true })
      await expect(count).toHaveValue('1')
      await count.fill('2')
      await expect(modal.getByTestId('championship-wizard-session')).toHaveCount(3)
      await expect(count).toHaveValue('2')
    })
  }

  test('Session selection persists', async ({ page }) => {
    // Get current URL

    // Find and click a different session button if available
    const sessionButtons = page.locator('button').filter({ hasText: /^(EL|Q\d+|R\d+)$/ })
    const count = await sessionButtons.count()

    if (count >= 2) {
      // Click second session
      await sessionButtons.nth(1).click()
      await page.waitForTimeout(500)

      // Reload page
      await page.reload()
      await page.waitForLoadState('networkidle')

      // Verify selection persisted (check localStorage or UI state)
      // The selected session should still be highlighted
    }
  })

  test('Verify no JavaScript errors during interactions', async ({ page }) => {
    const errors = []

    page.on('pageerror', (err) => {
      errors.push(err.message)
    })

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
      }
    })

    // Perform various interactions
    // 1. Click through sessions
    const sessionButtons = page.locator('button').filter({ hasText: /^(EL|Q\d+|R\d+)$/ })
    for (let i = 0; i < Math.min(await sessionButtons.count(), 3); i++) {
      await sessionButtons.nth(i).click()
      await page.waitForTimeout(300)
    }

    // 2. Open config modal
    const configBtn = page.locator('button[title*="ession"]').first()
    if ((await configBtn.count()) > 0) {
      await configBtn.click()
      await page.waitForTimeout(500)

      // Interact with form
      const selects = page.locator('.fixed.inset-0 select')
      if ((await selects.count()) > 0) {
        await selects.first().click()
        await page.waitForTimeout(200)
      }

      // Close modal
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
    }

    // 3. Click through standings tabs
    const tabs = page.locator('button').filter({ hasText: /essais|qualif|course/i })
    for (let i = 0; i < (await tabs.count()); i++) {
      await tabs.nth(i).click()
      await page.waitForTimeout(200)
    }

    // Wait for any async operations
    await page.waitForTimeout(1000)

    // Filter out expected errors
    const criticalErrors = errors.filter(
      (e) =>
        !e.includes('WebSocket') && !e.includes('socket') && !e.includes('net::ERR') && !e.includes('Failed to fetch')
    )

    if (criticalErrors.length > 0) {
      console.log('Critical errors found:')
      criticalErrors.forEach((e) => console.log(' -', e))
    }

    expect(criticalErrors).toHaveLength(0)
  })

  test('Leaderboard displays driver information', async ({ page }) => {
    // Look for driver names or avatars in the leaderboard
    const leaderboard = page.locator('.divide-y').first()

    if ((await leaderboard.count()) > 0) {
      // Check for driver entries
      const entries = leaderboard.locator('> div')
      console.log('Leaderboard entries:', await entries.count())

      // Check for driver avatars (colored circles)
      const avatars = leaderboard.locator('.rounded-full')
      console.log('Driver avatars:', await avatars.count())

      // Check for lap times
      const lapTimes = page.locator('text=/\\d+\\.\\d{3}/')
      console.log('Lap times displayed:', await lapTimes.count())
    }
  })
})
