<template>
  <div class="local-music-page h-full w-full bg-white dark:bg-black transition-colors duration-500">
    <n-scrollbar class="h-full">
      <div class="local-music-content pb-32">
        <!-- Hero Section -->
        <section class="hero-section relative overflow-hidden rounded-tl-2xl">
          <!-- 背景模糊效果 -->
          <div class="hero-bg absolute inset-0 -top-20">
            <div
              class="absolute inset-0 bg-gradient-to-br from-primary/20 via-transparent to-primary/10 blur-3xl opacity-50 dark:opacity-30"
            ></div>
            <div
              class="absolute inset-0 bg-gradient-to-b from-transparent via-white/80 to-white dark:via-black/80 dark:to-black"
            ></div>
          </div>

          <!-- Hero 内容 -->
          <div class="hero-content relative z-10 page-padding-x pt-6 pb-4">
            <div class="flex items-center gap-5">
              <div
                class="cover-container relative w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center shadow-lg ring-2 ring-white/50 dark:ring-neutral-800/50 shrink-0"
              >
                <i class="ri-folder-music-fill text-4xl text-primary opacity-80" />
              </div>

              <div class="info-content min-w-0">
                <h1
                  class="text-2xl md:text-3xl font-bold text-neutral-900 dark:text-white tracking-tight"
                >
                  {{ t('localMusic.title') }}
                </h1>
                <p class="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                  {{ headerSummary }}
                </p>
              </div>
            </div>
          </div>
        </section>

        <!-- Action Bar (Sticky on scroll) -->
        <section
          class="action-bar sticky top-0 z-20 page-padding-x py-3 md:py-4 bg-white/80 dark:bg-black/80 backdrop-blur-xl border-b border-neutral-100 dark:border-neutral-800/50"
        >
          <div class="flex items-center justify-between gap-4">
            <!-- 左侧：搜索框 -->
            <div class="flex-1 max-w-xs">
              <n-input
                v-model:value="searchKeyword"
                :placeholder="t('localMusic.search')"
                clearable
                size="small"
                round
              >
                <template #prefix>
                  <i class="ri-search-line text-neutral-400" />
                </template>
              </n-input>
            </div>

            <!-- 右侧：操作按钮 -->
            <div class="flex items-center gap-3">
              <!-- 下载管理 -->
              <button
                class="action-btn-icon w-10 h-10 rounded-full flex items-center justify-center transition-all"
                :class="
                  showDownloadPanel
                    ? 'bg-primary/10 text-primary'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400'
                "
                @click="toggleDownloadPanel"
              >
                <i class="ri-download-cloud-2-line text-lg" />
              </button>

              <!-- 播放全部按钮（仅本地歌曲视图；已下载/已缓存点单曲播放） -->
              <button
                v-if="activeSection === 'local' && filteredList.length > 0"
                class="action-btn-pill flex items-center gap-2 px-4 py-2 rounded-full font-semibold text-sm transition-all bg-primary text-white hover:bg-primary/90"
                @click="handlePlayAll"
              >
                <i class="ri-play-fill text-lg" />
                <span class="hidden md:inline">{{ t('localMusic.playAll') }}</span>
              </button>

              <!-- 扫描按钮 -->
              <button
                class="action-btn-icon w-10 h-10 rounded-full flex items-center justify-center bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-all"
                :disabled="localMusicStore.scanning"
                @click="handleScan"
              >
                <i
                  class="ri-refresh-line text-lg"
                  :class="{ 'animate-spin': localMusicStore.scanning }"
                />
              </button>

              <!-- 文件夹管理按钮（添加文件夹在管理面板内，工具栏只留一个入口） -->
              <button
                class="action-btn-icon w-10 h-10 rounded-full flex items-center justify-center transition-all"
                :class="
                  showFolderManager
                    ? 'bg-primary/10 text-primary'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800'
                "
                @click="toggleFolderManager"
              >
                <i class="ri-folder-settings-line text-lg" />
              </button>
            </div>
          </div>
        </section>

        <!-- 扫描进度提示 -->
        <section v-if="localMusicStore.scanning" class="page-padding-x mt-6">
          <div
            class="flex items-center gap-4 p-4 rounded-2xl bg-primary/5 dark:bg-primary/10 border border-primary/20"
          >
            <n-spin size="small" />
            <div>
              <p class="text-sm font-medium text-neutral-900 dark:text-white">
                {{ t('localMusic.scanning') }}
              </p>
              <p class="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                {{ t('localMusic.songCount', { count: localMusicStore.scanProgress }) }}
              </p>
            </div>
          </div>
        </section>

        <!-- 文件夹选择器（Capacitor：内联面板，不用 Teleport 弹层，墨水屏可用） -->
        <section v-if="folderPickerVisible" class="page-padding-x mt-4">
          <div class="rounded-xl border-2 border-neutral-800 dark:border-neutral-100 overflow-hidden bg-white dark:bg-transparent">
            <div class="flex items-center justify-between px-4 py-3 border-b-2 border-neutral-800 dark:border-neutral-100">
              <div class="flex items-center gap-2 min-w-0">
                <button
                  v-if="pickerPath !== '/storage/emulated/0'"
                  class="w-9 h-9 rounded-lg border-2 border-neutral-800 dark:border-neutral-100 flex items-center justify-center text-neutral-900 dark:text-neutral-100 font-bold active:bg-neutral-200 dark:active:bg-neutral-800"
                  @click="openPickerDir(parentPath(pickerPath))"
                >
                  <i class="ri-arrow-up-line text-lg"></i>
                </button>
                <span class="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate">{{
                  pickerPath
                }}</span>
              </div>
              <div class="flex items-center gap-2 shrink-0 ml-2">
                <button
                  class="px-4 py-2 rounded-lg text-sm font-bold border-2 border-neutral-800 dark:border-neutral-100 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 active:opacity-70"
                  @click="confirmPickFolder"
                >
                  {{ t('localMusic.chooseThisFolder') }}
                </button>
                <button
                  class="w-9 h-9 rounded-lg border-2 border-neutral-800 dark:border-neutral-100 flex items-center justify-center text-neutral-900 dark:text-neutral-100 font-bold active:bg-neutral-200 dark:active:bg-neutral-800"
                  @click="folderPickerVisible = false"
                >
                  <i class="ri-close-line text-lg"></i>
                </button>
              </div>
            </div>
            <div class="max-h-72 overflow-y-auto divide-y-2 divide-neutral-300 dark:divide-neutral-600">
              <p
                v-if="pickerDirs.length === 0"
                class="px-4 py-6 text-center text-sm text-neutral-500 dark:text-neutral-400"
              >
                {{ t('localMusic.noSubFolder') }}
              </p>
              <button
                v-for="dir in pickerDirs"
                :key="dir.path"
                class="w-full flex items-center gap-3 px-4 py-3.5 text-left active:bg-neutral-200 dark:active:bg-neutral-800"
                @click="openPickerDir(dir.path)"
              >
                <i class="ri-folder-line text-lg text-neutral-900 dark:text-neutral-100"></i>
                <span class="text-base font-medium text-neutral-900 dark:text-neutral-100 truncate">{{
                  dir.name
                }}</span>
              </button>
            </div>
          </div>
        </section>

        <!-- 文件夹管理（内联面板） -->
        <section v-if="showFolderManager" class="page-padding-x mt-4">
          <div
            class="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden"
          >
            <div
              class="flex items-center justify-between px-4 py-3 bg-neutral-50 dark:bg-neutral-900"
            >
              <span class="text-sm font-medium text-neutral-700 dark:text-neutral-300">{{
                t('localMusic.folderManage')
              }}</span>
              <button
                class="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800"
                @click="showFolderManager = false"
              >
                <i class="ri-close-line"></i>
              </button>
            </div>

            <!-- 添加文件夹（原工具栏按钮，收进管理面板） -->
            <button
              class="w-full flex items-center gap-3 px-4 py-3.5 text-left text-primary hover:bg-primary/5 transition-colors"
              @click="handleAddFolder"
            >
              <i class="ri-folder-add-line text-lg flex-shrink-0" />
              <span class="text-sm font-medium">{{ t('localMusic.addFolder') }}</span>
            </button>

            <div class="divide-y divide-neutral-100 dark:divide-white/5">
              <div
                v-for="folder in localMusicStore.folderPaths"
                :key="folder"
                class="flex items-center justify-between px-4 py-3"
              >
                <div class="flex items-center gap-3 min-w-0 flex-1">
                  <i class="ri-folder-line text-lg text-primary flex-shrink-0" />
                  <span class="text-sm text-neutral-700 dark:text-neutral-300 truncate">{{
                    folder
                  }}</span>
                </div>
                <button
                  class="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-red-500 hover:bg-red-500/10 transition-all flex-shrink-0 ml-2"
                  @click="handleRemoveFolder(folder)"
                >
                  <i class="ri-delete-bin-line" />
                </button>
              </div>
              <div
                v-if="localMusicStore.folderPaths.length === 0"
                class="text-center py-8 text-sm text-neutral-400"
              >
                {{ t('localMusic.emptyState') }}
              </div>
            </div>

            <!-- 已屏蔽的文件夹（可解除屏蔽） -->
            <div v-if="localMusicStore.blockedFolders.length > 0">
              <div class="px-4 pt-3 pb-1 text-xs text-neutral-400">
                {{ t('localMusic.blockedFolders') }}
              </div>
              <div class="divide-y divide-neutral-100 dark:divide-white/5">
                <div
                  v-for="folder in localMusicStore.blockedFolders"
                  :key="`blocked-${folder}`"
                  class="flex items-center justify-between px-4 py-3"
                >
                  <div class="flex items-center gap-3 min-w-0 flex-1">
                    <i class="ri-eye-off-line text-lg text-neutral-400 flex-shrink-0" />
                    <span class="text-sm text-neutral-400 truncate">{{ folder }}</span>
                  </div>
                  <button
                    class="px-3 py-1.5 rounded-full text-xs font-medium text-neutral-500 hover:text-primary hover:bg-primary/10 shrink-0 ml-2"
                    @click="localMusicStore.unblockFolder(folder)"
                  >
                    {{ t('localMusic.unblock') }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- 下载管理（内联面板：只放进行中的下载任务；已下载/已缓存已提升为上方固定分组） -->
        <section v-if="showDownloadPanel" class="page-padding-x mt-4">
          <div
            class="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden"
          >
            <div
              class="flex items-center justify-between px-4 py-3 bg-neutral-50 dark:bg-neutral-900"
            >
              <span class="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                {{ t('localMusic.downloading') }}（{{ activeTasks.length }}）
              </span>
              <button
                class="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800"
                @click="showDownloadPanel = false"
              >
                <i class="ri-close-line"></i>
              </button>
            </div>

            <div class="max-h-[45vh] overflow-y-auto">
            <!-- 正在下载 -->
            <div class="divide-y divide-neutral-100 dark:divide-white/5">
              <p
                v-if="activeTasks.length === 0"
                class="px-4 py-8 text-center text-xs text-neutral-400"
              >
                {{ t('localMusic.noDownloading') }}
              </p>
              <div v-for="task in activeTasks" :key="task.key" class="px-4 py-3">
                <div class="flex items-center justify-between gap-3">
                  <div class="min-w-0 flex-1">
                    <p class="text-sm truncate text-neutral-800 dark:text-neutral-200">
                      {{ task.name }} - {{ task.artistNames }}
                    </p>
                    <p class="text-[11px] mt-0.5" :class="taskStateColor(task.state)">
                      {{ taskStateText(task) }}
                    </p>
                  </div>
                  <button
                    class="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-red-500 hover:bg-red-500/10 shrink-0"
                    @click="downloadStore.offlineCancel(task.songId)"
                  >
                    <i class="ri-close-circle-line text-sm"></i>
                  </button>
                </div>
                <n-progress
                  v-if="task.state === 'downloading' || task.state === 'queued'"
                  class="mt-2"
                  type="line"
                  :percentage="Math.min(100, Math.round(task.progress))"
                  :height="6"
                  :border-radius="3"
                  :show-indicator="false"
                />
              </div>
            </div>

            </div>
          </div>
        </section>

        <!-- 分组筛选：全部歌曲 / 已下载 / 已缓存 / 自定义分组（同一行固定入口） -->
        <section class="page-padding-x mt-4">
          <div class="flex items-center gap-2 flex-wrap">
            <button
              class="px-3 py-1.5 rounded-full text-xs font-medium transition-colors"
              :class="
                isLocalAllActive
                  ? 'bg-primary text-white'
                  : 'text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800'
              "
              @click="selectLocalSection"
            >
              {{ t('localMusic.allSongs') }}
            </button>
            <button
              v-if="doneList.length > 0"
              class="px-3 py-1.5 rounded-full text-xs font-medium transition-colors"
              :class="
                activeSection === 'downloaded'
                  ? 'bg-primary text-white'
                  : 'text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800'
              "
              @click="selectDownloadedSection"
            >
              {{ t('localMusic.downloaded') }}（{{ doneList.length }}）
            </button>
            <button
              v-if="cachedCount > 0"
              class="px-3 py-1.5 rounded-full text-xs font-medium transition-colors"
              :class="
                activeSection === 'cached'
                  ? 'bg-primary text-white'
                  : 'text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800'
              "
              @click="selectCachedSection"
            >
              {{ t('localMusic.cached') }}（{{ cachedCount }}）
            </button>
            <button
              v-for="g in localMusicStore.customGroups"
              :key="g.id"
              class="px-3 py-1.5 rounded-full text-xs font-medium transition-colors max-w-[180px] truncate"
              :class="
                activeSection === 'local' && activeGroupId === g.id
                  ? 'bg-primary text-white'
                  : 'text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800'
              "
              @click="selectGroupSection(g.id)"
            >
              {{ g.name }}（{{ g.songs.length }}）
            </button>
            <button
              class="px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-800"
              @click="showGroupManager = !showGroupManager"
            >
              <i class="ri-list-settings-line text-sm"></i>
              {{ t('localMusic.groupManage') }}
            </button>
          </div>
        </section>

        <!-- 自定义分组：管理面板 -->
        <section v-if="showGroupManager" class="page-padding-x mt-3">
          <div
            class="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/60 overflow-hidden"
          >
            <div
              class="flex items-center justify-between px-4 py-3 border-b border-neutral-100 dark:border-white/5"
            >
              <h3 class="text-sm font-bold text-neutral-900 dark:text-white">
                {{ t('localMusic.groupManage') }}
              </h3>
              <button
                class="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-800"
                @click="showGroupManager = false"
              >
                <i class="ri-close-line"></i>
              </button>
            </div>
            <div class="px-4 py-3 flex items-center gap-2">
              <n-input
                v-model:value="newGroupName"
                size="small"
                :placeholder="t('localMusic.groupNamePlaceholder')"
                clearable
                @keyup.enter="createGroup"
              />
              <s-btn class="!px-3 !py-1 !text-xs" @click="createGroup">
                {{ t('localMusic.groupAdd') }}
              </s-btn>
            </div>
            <div class="divide-y divide-neutral-100 dark:divide-white/5">
              <p
                v-if="localMusicStore.customGroups.length === 0"
                class="px-4 py-6 text-center text-xs text-neutral-400"
              >
                {{ t('localMusic.groupEmpty') }}
              </p>
              <div
                v-for="g in localMusicStore.customGroups"
                :key="g.id"
                class="px-4 py-2.5 flex items-center gap-2"
              >
                <template v-if="editingGroupId === g.id">
                  <n-input
                    v-model:value="editingGroupName"
                    size="small"
                    class="flex-1"
                    @keyup.enter="saveGroupName(g.id)"
                  />
                  <button
                    class="w-7 h-7 rounded-full flex items-center justify-center text-primary hover:bg-neutral-100 dark:hover:bg-white/10"
                    @click="saveGroupName(g.id)"
                  >
                    <i class="ri-check-line"></i>
                  </button>
                  <button
                    class="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:bg-neutral-100 dark:hover:bg-white/10"
                    @click="editingGroupId = ''"
                  >
                    <i class="ri-close-line"></i>
                  </button>
                </template>
                <template v-else>
                  <button
                    class="flex-1 min-w-0 text-left flex items-center"
                    @click="selectGroupSection(g.id)"
                  >
                    <i class="ri-file-list-3-line text-neutral-400 mr-2"></i>
                    <span class="text-sm truncate text-neutral-900 dark:text-white">{{ g.name }}</span>
                    <span class="text-xs text-neutral-400 ml-2 shrink-0">({{ g.songs.length }})</span>
                  </button>
                  <button
                    class="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:text-primary hover:bg-neutral-100 dark:hover:bg-white/10"
                    :title="t('localMusic.groupPickSongs')"
                    @click="openSongPicker(g)"
                  >
                    <i class="ri-play-list-add-line text-sm"></i>
                  </button>
                  <button
                    class="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:text-primary hover:bg-neutral-100 dark:hover:bg-white/10"
                    :title="t('localMusic.groupPlay')"
                    @click="playGroup(g)"
                  >
                    <i class="ri-play-fill text-sm"></i>
                  </button>
                  <button
                    class="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:text-primary hover:bg-neutral-100 dark:hover:bg-white/10"
                    :title="t('localMusic.groupRename')"
                    @click="startRenameGroup(g)"
                  >
                    <i class="ri-edit-line text-sm"></i>
                  </button>
                  <button
                    class="w-7 h-7 rounded-full flex items-center justify-center text-neutral-400 hover:text-red-500 hover:bg-red-500/10"
                    :title="t('common.delete')"
                    @click="removeGroup(g.id)"
                  >
                    <i class="ri-delete-bin-line text-sm"></i>
                  </button>
                </template>
              </div>
            </div>
            <!-- 选歌区 -->
            <div
              v-if="pickerGroup"
              class="px-4 py-3 border-t border-neutral-100 dark:border-white/5"
            >
              <div class="flex items-center justify-between mb-2">
                <span class="text-xs text-neutral-500">
                  {{ t('localMusic.groupPickSongs') }} · {{ pickerGroup.name }}
                </span>
                <button
                  class="w-6 h-6 rounded-full flex items-center justify-center text-neutral-400 hover:bg-neutral-100 dark:hover:bg-white/10"
                  @click="closeSongPicker"
                >
                  <i class="ri-close-line text-sm"></i>
                </button>
              </div>
              <n-input
                v-model:value="pickerSearch"
                size="small"
                :placeholder="t('localMusic.search')"
                clearable
                class="mb-2"
              />
              <div class="max-h-[280px] overflow-y-auto flex flex-col gap-1">
                <label
                  v-for="entry in pickerEntries"
                  :key="entry.id"
                  class="flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-white/5 cursor-pointer"
                >
                  <n-checkbox
                    :checked="pickerSelected.includes(entry.filePath)"
                    @update:checked="(v: boolean) => togglePickerSong(entry.filePath, v)"
                  />
                  <span class="text-sm truncate flex-1 text-neutral-900 dark:text-white">
                    {{ entry.title }}
                  </span>
                  <span class="text-xs text-neutral-400 truncate max-w-[140px]">
                    {{ entry.artist }}
                  </span>
                </label>
                <p
                  v-if="pickerEntries.length === 0"
                  class="py-4 text-center text-xs text-neutral-400"
                >
                  {{ t('localMusic.emptyState') }}
                </p>
              </div>
            </div>
          </div>
        </section>

        <!-- 歌曲列表 -->
        <section class="list-section page-padding-x mt-6">
          <!-- 已下载：固定分组（行样式与「已缓存」保持一致） -->
          <div
            v-if="activeSection === 'downloaded'"
            class="divide-y divide-neutral-100 dark:divide-white/5"
          >
            <p v-if="doneList.length === 0" class="py-16 text-center text-xs text-neutral-400">
              {{ t('localMusic.noDownloaded') }}
            </p>
            <div
              v-for="record in doneList"
              :key="record.key"
              class="group flex items-center gap-3 px-1 py-3"
            >
              <!-- 封面：点击播放 -->
              <div
                class="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 cursor-pointer bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center"
                @click="handlePlayDownloaded(record)"
              >
                <i
                  v-if="!record.picUrl"
                  class="ri-music-2-line text-lg text-neutral-400"
                ></i>
                <img
                  v-else
                  :src="record.picUrl"
                  class="absolute inset-0 w-full h-full object-cover"
                  @error="onImgError"
                />
              </div>

              <div class="flex-1 min-w-0">
                <p class="text-sm truncate text-neutral-900 dark:text-white">{{ record.name }}</p>
                <p class="text-[11px] text-neutral-400 truncate">
                  {{ record.artistNames }} · {{ formatBytes(record.size) }} ·
                  {{ record.ext.toUpperCase() }}
                </p>
              </div>

              <div class="flex items-center gap-1 shrink-0">
                <!-- 删除 -->
                <button
                  class="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                  :title="t('common.delete')"
                  @click="handleDeleteDownloaded(record)"
                >
                  <i class="ri-delete-bin-line text-sm"></i>
                </button>
                <!-- 播放 -->
                <button
                  class="w-8 h-8 rounded-full flex items-center justify-center bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-primary hover:text-white transition-colors"
                  :title="t('localMusic.cachedPlay')"
                  @click="handlePlayDownloaded(record)"
                >
                  <i class="ri-play-fill"></i>
                </button>
              </div>
            </div>
            <p
              v-if="doneList.length > 0"
              class="py-3 text-[11px] text-neutral-400 leading-5 flex items-center justify-between gap-3"
            >
              <span>{{ t('localMusic.doneCountTip', { n: doneList.length }) }}</span>
              <button
                v-if="isElectron"
                class="flex items-center gap-1 shrink-0 px-2 py-1 rounded-full text-[11px] text-neutral-400 hover:text-primary hover:bg-neutral-100 dark:hover:bg-white/10"
                @click="openDownloadsFolder"
              >
                <i class="ri-folder-open-line text-sm"></i>
                {{ t('localMusic.openDownloadFolder') }}
              </button>
            </p>
          </div>

          <!-- 已缓存：固定分组（桌面磁盘缓存 / 安卓缓存歌曲 / Web 音频缓存） -->
          <div
            v-else-if="activeSection === 'cached'"
            class="divide-y divide-neutral-100 dark:divide-white/5"
          >
            <p
              v-if="isElectron && !cachedStats.enabled"
              class="py-16 text-center text-xs text-neutral-400"
            >
              {{ t('localMusic.cachedDisabled') }}
            </p>
            <p v-else-if="cachedSongs.length === 0" class="py-16 text-center text-xs text-neutral-400">
              {{ t('localMusic.cachedEmpty') }}
            </p>
            <template v-else>
              <div
                v-for="song in cachedSongs"
                :key="song.entry.key"
                class="group flex items-center gap-3 px-1 py-3"
              >
                <!-- 封面占位：点击播放 -->
                <div
                  class="relative w-11 h-11 rounded-xl overflow-hidden shrink-0 cursor-pointer bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center"
                  @click="handlePlayCached(song.result)"
                >
                  <i class="ri-music-2-line text-lg text-neutral-400"></i>
                </div>

                <div class="flex-1 min-w-0">
                  <p class="text-sm truncate text-neutral-900 dark:text-white">
                    {{ song.result.name }}
                  </p>
                  <p class="text-[11px] text-neutral-400 truncate">
                    {{ song.result.ar[0].name }} · {{ formatBytes(song.entry.size) }}
                  </p>
                </div>

                <div class="flex items-center gap-1 shrink-0">
                  <!-- 收藏 -->
                  <button
                    class="w-8 h-8 rounded-full flex items-center justify-center transition-colors"
                    :class="
                      isCachedFavorite(song.result)
                        ? 'text-red-500'
                        : 'text-neutral-400 hover:text-red-500 hover:bg-red-500/10'
                    "
                    :title="t('localMusic.cachedFavorite')"
                    @click="handleToggleFavoriteCached(song.result)"
                  >
                    <i class="iconfont icon-likefill text-sm"></i>
                  </button>
                  <!-- 加入播放列表 -->
                  <button
                    class="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-primary hover:bg-neutral-100 dark:hover:bg-white/10"
                    :title="t('localMusic.cachedAddToList')"
                    @click="handleAddCachedToPlayList(song.result)"
                  >
                    <i class="ri-play-list-add-line text-base"></i>
                  </button>
                  <!-- 下载（桌面：复制到下载文件夹 / 安卓：缓存转下载 / Web：保存 Blob） -->
                  <button
                    class="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-primary hover:bg-neutral-100 dark:hover:bg-white/10"
                    :title="t('localMusic.cachedDownload')"
                    @click="handleDownloadCached(song.entry)"
                  >
                    <i class="ri-download-2-line text-sm"></i>
                  </button>
                  <!-- 播放 -->
                  <button
                    class="w-8 h-8 rounded-full flex items-center justify-center bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-primary hover:text-white transition-colors"
                    :title="t('localMusic.cachedPlay')"
                    @click="handlePlayCached(song.result)"
                  >
                    <i class="ri-play-fill"></i>
                  </button>
                </div>
              </div>
              <p class="py-3 text-[11px] text-neutral-400 leading-5">
                {{ cachedHintText }}
              </p>
            </template>
          </div>

          <!-- 本地歌曲（原有按文件夹分组列表） -->
          <template v-else>
          <!-- 空状态 -->
          <div
            v-if="!localMusicStore.scanning && filteredList.length === 0"
            class="empty-state py-20 text-center"
          >
            <i class="ri-folder-music-fill text-5xl mb-4 text-neutral-200 dark:text-neutral-800" />
            <p class="text-neutral-400">{{ t('localMusic.emptyState') }}</p>
            <button
              class="mt-6 px-6 py-2 rounded-full bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-all"
              @click="handleAddFolder"
            >
              <i class="ri-folder-add-line mr-2" />
              {{ t('localMusic.scanFolder') }}
            </button>
          </div>

        <!-- 歌曲列表：按文件夹分组，可上下折叠 -->
        <div v-else-if="filteredList.length > 0" class="song-list-container">
          <template v-for="group in groupedSongs" :key="group.folder">
            <div
              class="flex items-center gap-2 w-full mt-3 mb-1 first:mt-0 bg-white dark:bg-transparent"
            >
              <button
                class="flex items-center gap-2.5 flex-1 min-w-0 text-left py-3.5 bg-white dark:bg-transparent"
                @click="toggleFolderGroup(group.folder)"
              >
                <i
                  class="text-xl text-neutral-800 dark:text-neutral-200 transition-transform duration-200"
                  :class="
                    collapsedFolders.has(group.folder)
                      ? 'ri-arrow-right-s-line'
                      : 'ri-arrow-down-s-line'
                  "
                />
                <i class="ri-folder-line text-lg text-neutral-900 dark:text-neutral-100" />
                <span
                  class="text-base font-bold text-neutral-900 dark:text-neutral-100 truncate flex-1"
                >
                  {{ folderDisplayName(group.folder) }}
                </span>
                <span class="text-sm font-medium text-neutral-700 dark:text-neutral-300">
                  {{ group.songs.length }}
                </span>
              </button>
              <!-- 屏蔽此文件夹（"其他文件夹"除外；自定义分组视图下不显示） -->
              <button
                v-if="group.folder !== t('localMusic.otherFolder') && activeGroupId === ''"
                class="w-9 h-9 rounded-lg flex items-center justify-center text-neutral-700 dark:text-neutral-300 shrink-0 bg-white dark:bg-transparent"
                :title="t('localMusic.blockFolder')"
                @click="handleBlockFolder(group.folder)"
              >
                <i class="ri-eye-off-line text-lg"></i>
              </button>
            </div>
            <template v-if="!collapsedFolders.has(group.folder)">
              <song-item
                v-for="(item, index) in group.songs"
                :key="item.id"
                :index="index"
                :item="item"
                :can-remove="true"
                @play="handlePlaySong"
                @remove-song="handleRemoveSong"
              />
            </template>
          </template>
        </div>
          </template>
        </section>
      </div>
    </n-scrollbar>
  </div>
</template>

<script setup lang="ts">
import { createDiscreteApi } from 'naive-ui';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import SongItem from '@/components/common/SongItem.vue';
import { isCapacitorNative } from '@/services/offlineDownload';
import { listCachedAudio } from '@/services/webAudioCache';
import { isElectron } from '@/utils';
import {
  STORAGE_ROOT,
  MIN_AUDIO_FILE_SIZE,
  ensureStoragePermission,
  listSubDirectories,
  openStorageSettings
} from '@/services/localMusicCapacitor';
import { useDownloadStore } from '@/store/modules/download';
import { useLocalMusicStore } from '@/store/modules/localMusic';
import { usePlayerStore } from '@/store/modules/player';
import { useSettingsStore } from '@/store/modules/settings';
import type { OfflineDownloadRecord, OfflineTask } from '@/services/offlineDownload';
import type { SongResult } from '@/types/music';
import { cachedEntryToSongResult, filterByKeyword, isUnderFolder, toSongResult } from '@/utils/localMusicUtils';

// ==================== Stores ====================
const { t } = useI18n();
const { message } = createDiscreteApi(['message']);
const localMusicStore = useLocalMusicStore();
const playerStore = usePlayerStore();
const settingsStore = useSettingsStore();
const downloadStore = useDownloadStore();

// ==================== State ====================
/** 搜索关键词 */
const searchKeyword = ref('');
/** 文件夹管理面板是否显示 */
const showFolderManager = ref(false);
/** 文件夹选择器面板是否显示（Capacitor） */
const folderPickerVisible = ref(false);
/** 文件夹选择器当前路径 */
const pickerPath = ref(STORAGE_ROOT);
/** 文件夹选择器子目录列表 */
const pickerDirs = ref<Array<{ name: string; path: string }>>([]);
/** 下载管理面板是否显示（只放进行中的下载任务） */
const showDownloadPanel = ref(false);
/**
 * 列表视图：本地歌曲 / 已下载 / 已缓存。
 * 已下载与已缓存改成和自定义分组并列的固定分组入口，
 * 不再塞在下载面板里（手机上那块面板会撑满一整屏，像单独一页）。
 */
const activeSection = ref<'local' | 'downloaded' | 'cached'>('local');
/** 磁盘缓存统计（已缓存歌曲，桌面端） */
const cachedStats = ref({
  enabled: false,
  directory: '',
  musicFiles: 0,
  musicSizeBytes: 0
});

/** 是否处于「全部歌曲」视图（本地歌曲 + 无自定义分组筛选） */
const isLocalAllActive = computed(
  () => activeSection.value === 'local' && activeGroupId.value === ''
);

/** 顶部副标题：跟随当前分组显示数量 */
const headerSummary = computed(() => {
  if (activeSection.value === 'downloaded') {
    return `${t('localMusic.downloaded')} · ${doneList.value.length}`;
  }
  if (activeSection.value === 'cached') {
    return `${t('localMusic.cached')} · ${cachedSongs.value.length}`;
  }
  return t('localMusic.songCount', { count: filteredList.value.length });
});

/** 下载管理面板开关：与文件夹管理互斥 */
const toggleDownloadPanel = (): void => {
  const next = !showDownloadPanel.value;
  showDownloadPanel.value = next;
  if (next) showFolderManager.value = false;
};

/** 切回全部歌曲视图 */
const selectLocalSection = (): void => {
  activeSection.value = 'local';
  activeGroupId.value = '';
};

/** 文件夹管理面板（含「添加文件夹」入口）开关：与下载管理互斥，避免两块面板叠在一起 */
const toggleFolderManager = (): void => {
  const next = !showFolderManager.value;
  showFolderManager.value = next;
  if (next) showDownloadPanel.value = false;
};

/** 切到「已下载」分组（刷新下载记录） */
const selectDownloadedSection = (): void => {
  activeSection.value = 'downloaded';
  activeGroupId.value = '';
  downloadStore.refreshCompleted().catch(() => undefined);
};

/** 切到「已缓存」分组（刷新统计与列表） */
const selectCachedSection = (): void => {
  activeSection.value = 'cached';
  activeGroupId.value = '';
  refreshCachedStats();
  refreshCachedList();
};

/** 选中自定义分组（同时切回本地歌曲视图） */
const selectGroupSection = (id: string): void => {
  activeSection.value = 'local';
  activeGroupId.value = activeGroupId.value === id ? '' : id;
};

const refreshCachedStats = async (): Promise<void> => {
  if (!isElectron || !window.electron?.ipcRenderer) return;
  try {
    const stats = await window.electron.ipcRenderer.invoke('get-disk-cache-stats');
    cachedStats.value = {
      enabled: !!stats?.enabled,
      directory: stats?.directory || '',
      musicFiles: stats?.musicFiles || 0,
      musicSizeBytes: stats?.musicSizeBytes || 0
    };
  } catch (error) {
    console.error('获取缓存统计失败:', error);
  }
};

// ==================== 已缓存歌曲（桌面端：磁盘缓存歌曲列表） ====================
interface CachedMusicEntry {
  key: string;
  songId: number;
  source: string;
  title: string;
  artist: string;
  size: number;
  createdAt: number;
  lastAccessAt: number;
  filePath: string;
}

const cachedList = ref<CachedMusicEntry[]>([]);

/** 页签计数：桌面 = 磁盘缓存歌曲数；安卓 = 缓存歌曲记录数；Web = 音频缓存条数 */
const cachedCount = computed(() => {
  if (isElectron) return cachedStats.value.musicFiles;
  if (isCapacitorNative) return downloadStore.offlineList.filter((r) => r.isCache).length;
  return cachedList.value.length;
});

/** 底部说明按平台区分 */
const cachedHintText = computed(() =>
  isElectron
    ? t('localMusic.cachedHint')
    : isCapacitorNative
      ? t('localMusic.cachedHintApp')
      : t('localMusic.cachedHintWeb')
);

/** 缓存条目 → 可播放 SongResult（按缓存键对应，便于模板同时取条目信息与结果） */
const cachedSongs = computed(() =>
  cachedList.value.map((entry) => ({ entry, result: cachedEntryToSongResult(entry) }))
);

const refreshCachedList = async (): Promise<void> => {
  if (isElectron) {
    if (!window.electron?.ipcRenderer) return;
    try {
      cachedList.value = await window.electron.ipcRenderer.invoke('get-disk-cache-music-list');
    } catch (error) {
      console.error('获取缓存歌曲列表失败:', error);
    }
    return;
  }
  if (isCapacitorNative) {
    // 安卓：缓存歌曲（isCache）离线记录即缓存列表，可离线播放 / 转为下载
    cachedList.value = downloadStore.offlineList
      .filter((r) => r.isCache)
      .map((r) => ({
        key: `offline-${r.filename}`,
        songId: r.id,
        source: 'netease',
        title: r.name,
        artist: r.artistNames,
        size: r.size,
        createdAt: r.downloadedAt,
        lastAccessAt: r.downloadedAt,
        filePath: r.filename
      }));
    return;
  }
  // Web：IndexedDB 音频 Blob 缓存（播放过的在线歌曲自动缓存）
  try {
    const list = await listCachedAudio();
    cachedList.value = list.map((m) => ({
      key: m.key,
      songId: m.songId,
      source: m.source,
      title: m.title,
      artist: m.artist,
      size: m.size,
      createdAt: m.createTime,
      lastAccessAt: m.lastAccessAt,
      filePath: ''
    }));
  } catch (error) {
    console.error('获取音频缓存列表失败:', error);
  }
};

const isCachedFavorite = (song: SongResult): boolean =>
  playerStore.favoriteList.includes(Number(song.id));

const handleToggleFavoriteCached = (song: SongResult): void => {
  const id = Number(song.id);
  if (playerStore.favoriteList.includes(id)) {
    playerStore.removeFromFavorite(id);
  } else {
    playerStore.addToFavorite(id);
  }
};

const handleAddCachedToPlayList = (song: SongResult): void => {
  if (playerStore.playList.some((s) => String(s.id) === String(song.id))) {
    message.warning(t('localMusic.cachedAlreadyInList'));
    return;
  }
  playerStore.playList.push(song);
  message.success(t('localMusic.cachedAddedToList'));
};

/** 下载缓存歌曲（按平台）：
 * 桌面 = 复制缓存文件到系统下载文件夹；安卓 = 缓存转正式下载；Web = Blob 保存 */
const handleDownloadCached = async (entry: CachedMusicEntry): Promise<void> => {
  if (isElectron) {
    if (!window.electron?.ipcRenderer) return;
    try {
      const result = await window.electron.ipcRenderer.invoke(
        'copy-cached-music-file',
        entry.key
      );
      if (result?.success) {
        message.success(`${t('localMusic.cachedDownloadDone')}`);
        // 已注册进主进程「已下载」记录，刷新列表让已下载页签立即显示
        downloadStore.refreshCompleted().catch(() => undefined);
      } else {
        message.error(`${t('localMusic.cachedDownloadFailed')}${result?.error ? `：${result.error}` : ''}`);
      }
    } catch (error) {
      console.error('复制缓存歌曲失败:', error);
      message.error(t('localMusic.cachedDownloadFailed'));
    }
    return;
  }
  if (isCapacitorNative) {
    // 安卓：把缓存歌曲挪到正式下载目录（Download/Music/cache → Download/Music）
    try {
      const record = downloadStore.findOffline(entry.songId);
      if (!record || !record.isCache) {
        message.error(t('localMusic.cachedDownloadFailed'));
        return;
      }
      const ok = await downloadStore.offlineMoveToDownload(record);
      if (ok) {
        message.success(t('localMusic.cachedConvertDone'));
        refreshCachedList();
      } else {
        message.error(t('localMusic.cachedConvertFailed'));
      }
    } catch (error) {
      console.error('缓存转下载失败:', error);
      message.error(t('localMusic.cachedConvertFailed'));
    }
    return;
  }
  // Web：从 IndexedDB 取 Blob 保存到本地
  try {
    const { getAudioCacheBlob } = await import('@/services/webAudioCache');
    const blob = await getAudioCacheBlob(entry.songId);
    if (!blob) {
      message.error(t('localMusic.cachedDownloadFailed'));
      return;
    }
    const ext = (entry as any).format || 'mp3';
    const name = `${entry.artist ? `${entry.artist} - ` : ''}${entry.title || entry.songId}.${ext}`.replace(
      /[\\/:*?"<>|]/g,
      '_'
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    message.success(t('localMusic.cachedDownloadDone'));
  } catch (error) {
    console.error('保存缓存歌曲失败:', error);
    message.error(t('localMusic.cachedDownloadFailed'));
  }
};

const handlePlayCached = async (song: SongResult): Promise<void> => {
  try {
    // 默认把整个已缓存列表作为播放上下文：点击的歌立即播放，其余按列表排队；
    // singleSongPlayMode='add' 时退化为仅追加单曲（尊重现有设置）
    playerStore.prepareSongPlayback(
      song,
      cachedSongs.value.map((s) => s.result).filter(Boolean)
    );
    await playerStore.setPlay(song);
    playerStore.setPlayMusic(true);
    playerStore.setIsPlay(true);
  } catch (error) {
    console.error('播放缓存歌曲失败:', error);
    message.error(t('localMusic.cachedPlayFailed'));
  }
};
/** 折叠的文件夹分组（路径集合） */
const collapsedFolders = ref<Set<string>>(new Set());

/** 展开/折叠某个文件夹分组 */
const toggleFolderGroup = (folder: string): void => {
  const next = new Set(collapsedFolders.value);
  if (next.has(folder)) {
    next.delete(folder);
  } else {
    next.add(folder);
  }
  collapsedFolders.value = next;
};

// ==================== Computed ====================
/**
 * 关键词过滤后的本地音乐列表。
 * 小文件（铃声/提示音，< 1MB）自动忽略，不展示也不计入。
 */
const filteredList = computed(() => {
  const list = filterByKeyword(localMusicStore.musicList, searchKeyword.value);
  return list.filter((entry) => {
    // 小于 1MB 的视为非正常音频（几秒的铃声等），自动忽略
    if ((entry.fileSize || 0) < MIN_AUDIO_FILE_SIZE) return false;
    // 被屏蔽文件夹下的条目不展示
    const folder = localMusicStore.folderPaths.find((f) => isUnderFolder(entry.filePath, f));
    if (folder && localMusicStore.blockedFolders.includes(folder)) return false;
    // 自定义分组筛选：仅显示该分组包含的歌曲
    const active = activeGroup.value;
    if (active && !active.songs.includes(entry.filePath)) return false;
    return true;
  });
});

/** 按文件夹分组，可上下折叠。
 * Capacitor（App）：按歌曲的直接父文件夹分组——所选文件夹根下的文件一组，
 * 其下每个一级子文件夹各自一组，层级一目了然。
 * 桌面 Electron：保持按已配置文件夹分组。 */
/** 歌曲所属分组 key（与 groupedSongs 分组规则一致） */
const songGroupKey = (entry: (typeof filteredList.value)[number]): string => {
  if (isCapacitorNative) {
    // App 端：按直接父文件夹分组
    const trimmed = entry.filePath.replace(/\/+$/, '');
    const idx = trimmed.lastIndexOf('/');
    return idx > 0 ? trimmed.slice(0, idx) : trimmed;
  }
  // 桌面端：按已配置文件夹分组
  const folders = localMusicStore.folderPaths;
  return folders.find((f) => isUnderFolder(entry.filePath, f)) || t('localMusic.otherFolder');
};

/** 分组 key → 该分组歌曲列表（播放上下文用：播放某分组时只加载这个分组的歌） */
const groupSongsByFolder = computed(() => {
  const map = new Map<string, SongResult[]>();
  // 选中自定义分组时展示为单一扁平分组（不按文件夹拆分）
  const active = activeGroup.value;
  if (active) {
    map.set(
      active.name,
      filteredList.value.map(toSongResult)
    );
    return map;
  }
  for (const entry of filteredList.value) {
    const key = songGroupKey(entry);
    const list = map.get(key) || [];
    const result = toSongResult(entry);
    // 推荐缓存歌曲打标记：Download/Music/cache 下的文件，按文件名匹配离线记录
    const basename = entry.filePath.split('/').pop() || '';
    if (entry.filePath.includes('/Download/Music/cache/')) {
      const record = downloadStore.findOfflineByFilename(basename);
      if (record) {
        (result as any).__isCache = true;
        (result as any).__cacheFilename = basename;
      }
    }
    list.push(result);
    map.set(key, list);
  }
  return map;
});

const groupedSongs = computed(() =>
  Array.from(groupSongsByFolder.value.entries()).map(([folder, songs]) => ({ folder, songs }))
);

/** 进行中的下载任务（排队 + 下载中 + 失败） */
const activeTasks = computed(() =>
  Array.from(downloadStore.offlineTasks.values()).filter(
    (task) => task.state !== 'completed' && task.state !== 'cancelled'
  )
);

/** 屏蔽文件夹分组（连同其歌曲一起从列表移除，持久化） */
const handleBlockFolder = async (folder: string): Promise<void> => {
  await localMusicStore.blockFolder(folder);
  message.success(t('localMusic.folderBlocked'));
};

// ==================== Folder picker (Capacitor) ====================
const parentPath = (path: string): string => {
  const trimmed = path.replace(/\/+$/, '');
  const idx = trimmed.lastIndexOf('/');
  return idx > 0 ? trimmed.slice(0, idx) : STORAGE_ROOT;
};

const openPickerDir = async (path: string): Promise<void> => {
  try {
    pickerDirs.value = await listSubDirectories(path);
    pickerPath.value = path;
  } catch (error) {
    console.error('读取目录失败:', error);
    message.error(t('localMusic.readDirFailed'));
  }
};

const confirmPickFolder = async (): Promise<void> => {
  localMusicStore.addFolder(pickerPath.value);
  folderPickerVisible.value = false;
  await localMusicStore.scanFolders();
};

/** 文件夹路径显示名：去掉 /storage/emulated/0 前缀 */
const folderDisplayName = (folder: string): string =>
  folder.startsWith(`${STORAGE_ROOT}/`) ? folder.slice(STORAGE_ROOT.length + 1) : folder;

// ==================== Methods ====================

/**
 * 选择并添加文件夹
 * Electron：系统文件夹选择对话框
 * Capacitor：内联文件夹选择器（Android 存储权限 + 目录浏览）
 */
async function handleAddFolder(): Promise<void> {
  if (isCapacitorNative) {
    const perm = await ensureStoragePermission();
    if (!perm.granted) {
      message.error(
        `${t('localMusic.storagePermissionDenied')}${perm.reason ? `（${perm.reason}）` : ''}`
      );
      // 引导到系统设置手动开启（弹框被拒/永久拒绝时用户只能在这里开）
      await openStorageSettings();
      return;
    }
    showDownloadPanel.value = false;
    showFolderManager.value = false;
    folderPickerVisible.value = true;
    await openPickerDir(STORAGE_ROOT);
    return;
  }

  try {
    const result = await window.electron.ipcRenderer.invoke('select-directory');
    if (result && !result.canceled && result.filePaths?.length > 0) {
      localMusicStore.addFolder(result.filePaths[0]);
      // 添加文件夹后自动触发扫描
      await localMusicStore.scanFolders();
    }
  } catch (error) {
    console.error('选择文件夹失败:', error);
    message.error(String(error));
  }
}

/**
 * 移除文件夹（同时清理该文件夹下的缓存条目，歌曲总数立即更新）
 * @param folder 要移除的文件夹路径
 */
async function handleRemoveFolder(folder: string): Promise<void> {
  await localMusicStore.removeFolder(folder);
}

/**
 * 触发扫描
 */
async function handleScan(): Promise<void> {
  if (localMusicStore.folderPaths.length === 0) {
    // 没有配置文件夹：先清掉可能残留的历史条目，再引导用户添加文件夹
    await localMusicStore.scanFolders();
    await handleAddFolder();
    return;
  }
  if (isCapacitorNative) {
    const perm = await ensureStoragePermission();
    if (!perm.granted) {
      message.error(
        `${t('localMusic.storagePermissionDenied')}${perm.reason ? `（${perm.reason}）` : ''}`
      );
      await openStorageSettings();
      return;
    }
  }
  await localMusicStore.scanFolders();
}

/**
 * 播放单曲
 * SongItem 内部已通过 playMusicEvent 调用 playerStore.setPlay 触发播放
 * 此处只需设置播放列表上下文，确保上下一首切换正常
 * @param song SongItem 组件 emit 的 SongResult 对象
 */
async function handlePlaySong(song: SongResult): Promise<void> {
  try {
    // 播放列表上下文范围由设置开关控制（本地音乐按分组播放）：
    // 开（默认）：只加载点击歌曲所在分组的歌（单独文件夹），点其他分组自动切换
    // 关（累计模式）：点分组 1 装分组 1，再点分组 2 把分组 2 追加进去，逐组累计
    const byGroup = settingsStore.setData.localMusicPlaylistByGroup !== false;
    const entry = filteredList.value.find((e) => String(e.id) === String(song.id));
    const groupKey = entry ? songGroupKey(entry) : '';
    const groupSongs =
      (groupKey && groupSongsByFolder.value.get(groupKey)) || filteredSongResults.value;

    if (byGroup) {
      playerStore.prepareSongPlayback(song, groupSongs);
      return;
    }

    // 累计模式：把点击歌曲所在分组追加进累计列表（按分组 key 去重，组内歌不重复追加）
    if (groupKey && !cumulativeGroupKeys.value.has(groupKey)) {
      const existingIds = new Set(cumulativeList.value.map((s) => String(s.id)));
      for (const s of groupSongs) {
        if (!existingIds.has(String(s.id))) cumulativeList.value.push(s);
      }
      cumulativeGroupKeys.value.add(groupKey);
    }
    playerStore.prepareSongPlayback(song, cumulativeList.value);
  } catch (error) {
    console.error('播放本地音乐失败:', error);
  }
}

/** 累计模式状态：已纳入的分组 key 与累计歌曲列表 */
const cumulativeGroupKeys = ref(new Set<string>());
const cumulativeList = ref<SongResult[]>([]);

/** 累计模式重置：开关切换、所选文件夹变化或播放全部时清空累计 */
watch(
  () => [settingsStore.setData.localMusicPlaylistByGroup, [...localMusicStore.folderPaths]],
  () => {
    cumulativeGroupKeys.value = new Set();
    cumulativeList.value = [];
  }
);

/** 过滤后的完整 SongResult 列表（播放全部/上下文用） */
const filteredSongResults = computed(() => filteredList.value.map(toSongResult));

/**
 * 从本地列表移除单曲（仅软件层面移除，不删除磁盘文件）
 * @param id SongResult.id，即 LocalMusicEntry.id（hex 字符串）
 */
async function handleRemoveSong(id: number | string): Promise<void> {
  try {
    // 同步从自定义分组清理（按文件路径归组）
    const entry = localMusicStore.musicList.find((e) => String(e.id) === String(id));
    if (entry) localMusicStore.removeSongFromGroups(entry.filePath);
    await localMusicStore.removeEntry(String(id));
    message.success(t('localMusic.removedFromLibrary'));
  } catch (error) {
    console.error('移除本地歌曲失败:', error);
    message.error(String(error));
  }
}

/**
 * 播放全部
 * 将完整列表转换为 SongResult[] 后设置为播放列表并从第一首开始播放
 */
async function handlePlayAll(): Promise<void> {
  if (filteredSongResults.value.length === 0) return;

  // 播放全部后重置累计模式，后续点歌从点击的分组重新开始累计
  cumulativeGroupKeys.value = new Set();
  cumulativeList.value = [];

  try {
    const firstSong = filteredSongResults.value[0];
    const entry = filteredList.value[0];

    // 检查第一首歌文件是否存在
    if (isCapacitorNative) {
      const { fileExists: exists } = await import('@/services/localMusicCapacitor');
      if (!(await exists(entry.filePath))) {
        message.error(t('localMusic.fileNotFound'));
        return;
      }
    } else {
      const existResult = await window.electron.ipcRenderer.invoke(
        'check-file-exists',
        entry.filePath
      );
      if (!existResult) {
        message.error(t('localMusic.fileNotFound'));
        return;
      }
    }

    // 设置播放列表并播放第一首
    playerStore.setPlayList(filteredSongResults.value);
    await playerStore.setPlay(firstSong);
  } catch (error) {
    console.error('播放全部失败:', error);
  }
}

// ==================== 下载管理 ====================
const formatBytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0 B';
  const units = [
    { v: 1024 * 1024 * 1024, s: 'GB' },
    { v: 1024 * 1024, s: 'MB' },
    { v: 1024, s: 'KB' }
  ];
  for (const u of units) {
    if (bytes >= u.v) return `${(bytes / u.v).toFixed(1)} ${u.s}`;
  }
  return `${bytes} B`;
};

const taskStateText = (task: OfflineTask): string => {
  switch (task.state) {
    case 'queued':
      return t('localMusic.taskQueued');
    case 'downloading':
      return task.total > 0
        ? `${task.progress.toFixed(1)}% · ${formatBytes(task.loaded)} / ${formatBytes(task.total)}`
        : `${formatBytes(task.loaded)}`;
    case 'error':
      return `${t('localMusic.taskFailed')}${task.error ? `：${task.error}` : ''}`;
    default:
      return task.state;
  }
};

const taskStateColor = (state: string): string => {
  switch (state) {
    case 'downloading':
      return 'text-primary';
    case 'error':
      return 'text-red-500';
    default:
      return 'text-neutral-400';
  }
};

const onImgError = (event: Event) => {
  (event.target as HTMLImageElement).style.visibility = 'hidden';
};

// ==================== 已下载（桌面端：主进程下载记录；Capacitor：离线记录） ====================
interface DoneRow {
  key: string;
  kind: 'desktop' | 'capacitor';
  id: number;
  name: string;
  artistNames: string;
  picUrl: string;
  size: number;
  ext: string;
  path?: string;
  offline?: OfflineDownloadRecord;
}

/** 已下载列表：桌面端读主进程 downloadedSongs 记录（含缓存复制出来的文件） */
const doneList = computed<DoneRow[]>(() => {
  if (isElectron) {
    return downloadStore.completedList.map((item: any) => ({
      key: `desktop-${item.path || item.id}`,
      kind: 'desktop' as const,
      id: item.id || 0,
      name: item.name || item.filename || '未知歌曲',
      artistNames: item.ar?.map((a: any) => a.name).join(' / ') || '',
      picUrl: item.picUrl || '',
      size: item.size || 0,
      ext: (item.type || 'mp3').toUpperCase(),
      path: item.path
    }));
  }
  // 安卓：离线记录里 isCache 的是缓存歌，归「已缓存」分组，这里只留正式下载
  return downloadStore.offlineList
    .filter((r) => !r.isCache)
    .map((r) => ({
      key: `offline-${r.filename}`,
      kind: 'capacitor' as const,
      id: r.id,
      name: r.name,
      artistNames: r.artistNames,
      picUrl: r.picUrl,
      size: r.size,
      ext: r.ext.toUpperCase(),
      offline: r
    }));
});

/** djb2 路径 hash（与本地音乐 id 规则一致，用于构造临时播放条目） */
const hashPath = (p: string): string => {
  let hash = 0;
  for (let i = 0; i < p.length; i++) {
    hash = ((hash << 5) - hash + p.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(16);
};

/** 打开下载文件夹（桌面端：应用设置的下载目录，未设置则用系统下载目录） */
const openDownloadsFolder = async (): Promise<void> => {
  try {
    let dir = settingsStore.setData?.downloadPath;
    if (!dir && window.electron?.ipcRenderer) {
      dir = await window.electron.ipcRenderer.invoke('get-downloads-path');
    }
    if (dir && window.electron?.ipcRenderer) {
      window.electron.ipcRenderer.send('open-directory', dir);
    }
  } catch (error) {
    console.error('打开下载文件夹失败:', error);
  }
};

/** 播放桌面端已下载歌曲：直接播本地文件（local://），不重新在线解析 */
const playDesktopCompleted = async (row: DoneRow): Promise<void> => {
  const meta = {
    filePath: row.path || '',
    title: row.name,
    artist: row.artistNames,
    album: '',
    duration: 0,
    coverPath: null,
    lyrics: null,
    fileSize: row.size,
    modifiedTime: 0
  };
  const song = toSongResult({ ...meta, id: hashPath(meta.filePath) } as any);
  await playerStore.setPlay(song);
  playerStore.setPlayMusic(true);
  playerStore.setIsPlay(true);
};

/** 播放已下载歌曲（桌面播本地文件 / Capacitor 复用下载页链路） */
const handlePlayDownloaded = async (row: DoneRow) => {
  try {
    if (row.kind === 'desktop') {
      await playDesktopCompleted(row);
      return;
    }
    const song = await downloadStore.getOfflinePlayableSong(row.offline!);
    await playerStore.setPlay(song);
    playerStore.setPlayMusic(true);
    playerStore.setIsPlay(true);
  } catch (error) {
    console.error('离线播放失败:', error);
    message.error(`播放失败：${row.name}`);
  }
};

/** 删除已下载歌曲（文件 + 记录） */
const handleDeleteDownloaded = async (row: DoneRow) => {
  try {
    if (row.kind === 'desktop') {
      await window.api.downloadDeleteCompleted(row.path!);
      await downloadStore.refreshCompleted();
    } else {
      await downloadStore.offlineDelete(row.offline!);
    }
    message.success(`已删除：${row.name}`);
  } catch (error) {
    console.error('删除离线歌曲失败:', error);
    message.error(`删除失败：${row.name}`);
  }
};

// ==================== 自定义分组 ====================
const activeGroupId = ref('');
const activeGroup = computed(
  () => localMusicStore.customGroups.find((g) => g.id === activeGroupId.value) || null
);
const showGroupManager = ref(false);
const newGroupName = ref('');
const editingGroupId = ref('');
const editingGroupName = ref('');
/** 当前正在选歌的分组（面板内嵌选歌区） */
const pickerGroup = ref<{ id: string; name: string; songs: string[] } | null>(null);
const pickerSearch = ref('');
const pickerSelected = ref<string[]>([]);

const createGroup = (): void => {
  const id = localMusicStore.addCustomGroup(newGroupName.value);
  if (id) newGroupName.value = '';
};

const startRenameGroup = (g: { id: string; name: string }): void => {
  editingGroupId.value = g.id;
  editingGroupName.value = g.name;
};

const saveGroupName = (id: string): void => {
  localMusicStore.renameCustomGroup(id, editingGroupName.value);
  editingGroupId.value = '';
};

const removeGroup = (id: string): void => {
  localMusicStore.deleteCustomGroup(id);
  if (activeGroupId.value === id) activeGroupId.value = '';
  if (pickerGroup.value?.id === id) pickerGroup.value = null;
};

const openSongPicker = (g: { id: string; name: string; songs: string[] }): void => {
  pickerGroup.value = g;
  pickerSelected.value = [...g.songs];
  pickerSearch.value = '';
};

const closeSongPicker = (): void => {
  if (pickerGroup.value) {
    localMusicStore.setCustomGroupSongs(pickerGroup.value.id, pickerSelected.value);
  }
  pickerGroup.value = null;
};

const togglePickerSong = (filePath: string, checked: boolean): void => {
  const set = new Set(pickerSelected.value);
  if (checked) set.add(filePath);
  else set.delete(filePath);
  pickerSelected.value = [...set];
  if (pickerGroup.value) {
    localMusicStore.setCustomGroupSongs(pickerGroup.value.id, pickerSelected.value);
  }
};

/** 选歌候选：全库（搜索 + 正常音频过滤） */
const pickerEntries = computed(() =>
  filterByKeyword(localMusicStore.musicList, pickerSearch.value).filter(
    (entry) => (entry.fileSize || 0) >= MIN_AUDIO_FILE_SIZE
  )
);

/** 播放整个分组：分组歌曲作为播放上下文，从第一首开始播 */
const playGroup = async (g: { id: string; name: string; songs: string[] }): Promise<void> => {
  const byPath = new Map(localMusicStore.musicList.map((e) => [e.filePath, e]));
  const songs = g.songs
    .map((p) => byPath.get(p))
    .filter((entry) => !!entry)
    .map((entry) => toSongResult(entry as any));
  if (!songs.length) {
    message.warning(t('localMusic.groupEmptyPlay'));
    return;
  }
  playerStore.prepareSongPlayback(songs[0], songs);
  playerStore.setPlayMusic(true);
  playerStore.setIsPlay(true);
};

/**
 * 已下载 / 已缓存为空时默认隐藏分组入口：
 * 若当前正停在这个分组（例如删掉最后一首），自动退回「全部歌曲」，避免看到空页。
 */
watch([doneList, cachedCount], ([downloaded, cached]) => {
  if (activeSection.value === 'downloaded' && downloaded.length === 0) selectLocalSection();
  else if (activeSection.value === 'cached' && cached === 0) selectLocalSection();
});

// ==================== Lifecycle ====================
onMounted(async () => {
  // 正常版：进入页面立即主动申请存储权限（专用版跳过申请，直接按已授权处理）
  if (isCapacitorNative) {
    const perm = await ensureStoragePermission();
    if (!perm.granted) {
      message.warning(
        `${t('localMusic.storagePermissionDenied')}${perm.reason ? `（${perm.reason}）` : ''}`
      );
    } else if (localMusicStore.folderPaths.length > 0 && !localMusicStore.musicList.length) {
      // 已配置过文件夹但还没有列表（例如刚授权完）：自动重扫
      await localMusicStore.scanFolders();
    }
  }
  // 启动时的自动扫描可能仍在进行，此时不要用缓存快照覆盖扫描结果
  if (localMusicStore.scanning) {
    return;
  }
  // 进入页面时从 IndexedDB 缓存加载音乐列表
  await localMusicStore.loadFromCache();
  // 桌面端：进入页面刷新「已下载」记录（含缓存复制出来的文件）
  if (isElectron) {
    downloadStore.refreshCompleted().catch(() => undefined);
  }
  // 分组入口的数量要在进页面就显示，缓存列表/统计提前刷新一次
  refreshCachedStats();
  refreshCachedList();
});
</script>

<style scoped>
/* 虚拟列表样式 */
.song-virtual-list {
  @apply w-full;
}

.song-virtual-list :deep(.n-virtual-list__scroll) {
  scrollbar-width: thin;
}

.song-virtual-list :deep(.n-virtual-list__scroll)::-webkit-scrollbar {
  width: 6px;
}

.song-virtual-list :deep(.n-virtual-list__scroll)::-webkit-scrollbar-thumb {
  @apply bg-neutral-300 dark:bg-neutral-700 rounded-full;
}

.song-virtual-list :deep(.n-virtual-list__scroll)::-webkit-scrollbar-track {
  @apply bg-transparent;
}
</style>
