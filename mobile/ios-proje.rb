# `npx cap add ios` ile üretilen Xcode projesine oyunun kendi dosyalarını ekler (v10.28). Mac'te, patch-native.sh ios içinden çalışır (CocoaPods'un getirdiği xcodeproj ile).
#   ruby ios-proje.rb          → DonguEkran.swift (ana ekran), PrivacyInfo.xcprivacy (gizlilik bildirimi), diller (tr, en)
#   ruby ios-proje.rb test     → ayrıca iki deneme hedefi (mağaza paketine girmez): DonguTests (App Store satın alması Apple'ın deneme ortamında, StoreKitTest) ve
#                                DonguDokunma (gerçek parmak hareketiyle oyun: klavye, bağlantı, sürükleme; mobile/ios-test/dokunma)
require 'xcodeproj'
require 'fileutils'
kok = __dir__
yol = File.join(kok, 'ios/App/App.xcodeproj')
proje = Xcodeproj::Project.open(yol)
app = proje.targets.find { |t| t.name == 'App' } or abort 'HATA: App hedefi bulunamadı'
grup = proje.main_group.children.find { |g| g.respond_to?(:path) && g.path == 'App' } or abort 'HATA: App grubu bulunamadı'
%w[DonguEkran.swift PrivacyInfo.xcprivacy].each do |ad|
  FileUtils.cp(File.join(kok, 'ios-ekle', ad), File.join(kok, 'ios/App/App', ad))
  next if grup.files.any? { |f| f.path == ad }
  ref = grup.new_file(ad)
  ad.end_with?('.swift') ? app.add_file_references([ref]) : app.add_resources([ref])
end
proje.root_object.known_regions = (proje.root_object.known_regions + %w[tr en]).uniq
proje.root_object.development_region = 'tr'
if ARGV[0] == 'test' && proje.targets.none? { |t| t.name == 'DonguTests' }
  dizin = File.join(kok, 'ios/App/DonguTests')
  FileUtils.mkdir_p(dizin)
  FileUtils.cp(Dir[File.join(kok, 'ios-test', '*.{swift,storekit}')], dizin)
  t = proje.new_target(:unit_test_bundle, 'DonguTests', :ios, '17.0', nil, :swift)
  tg = proje.main_group.new_group('DonguTests', 'DonguTests')
  Dir[File.join(dizin, '*')].sort.each { |f| r = tg.new_file(File.basename(f)); f.end_with?('.swift') ? t.add_file_references([r]) : t.add_resources([r]) }
  t.add_dependency(app)
  t.build_configurations.each do |c|
    s = c.build_settings
    s['TEST_HOST'] = '$(BUILT_PRODUCTS_DIR)/App.app/App'
    s['BUNDLE_LOADER'] = '$(TEST_HOST)'
    s['PRODUCT_BUNDLE_IDENTIFIER'] = 'app.dongu.okey.deneme'
    s['PRODUCT_NAME'] = 'DonguTests'
    s['GENERATE_INFOPLIST_FILE'] = 'YES'
    s['SWIFT_VERSION'] = '5.0'
    s['TARGETED_DEVICE_FAMILY'] = '1,2'
    s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@loader_path/Frameworks']
  end
  dd = File.join(kok, 'ios/App/DonguDokunma')
  FileUtils.mkdir_p(dd)
  FileUtils.cp(File.join(kok, 'ios-test/dokunma/DonguDokunma.swift'), dd)
  u = proje.new_target(:ui_test_bundle, 'DonguDokunma', :ios, '17.0', nil, :swift)
  ug = proje.main_group.new_group('DonguDokunma', 'DonguDokunma')
  u.add_file_references([ug.new_file('DonguDokunma.swift')])
  u.add_dependency(app)
  u.build_configurations.each do |c|
    s = c.build_settings
    s['TEST_TARGET_NAME'] = 'App'
    s['PRODUCT_BUNDLE_IDENTIFIER'] = 'app.dongu.okey.dokunma'
    s['PRODUCT_NAME'] = 'DonguDokunma'
    s['GENERATE_INFOPLIST_FILE'] = 'YES'
    s['SWIFT_VERSION'] = '5.0'
    s['TARGETED_DEVICE_FAMILY'] = '1,2'
    s['LD_RUNPATH_SEARCH_PATHS'] = ['$(inherited)', '@executable_path/Frameworks', '@loader_path/Frameworks']
  end
  sema = Xcodeproj::XCScheme.new
  sema.configure_with_targets(app, t)
  sema.add_test_target(u)
  sema.save_as(yol, 'App', true)
end
proje.save
puts "xcode projesi ayarlandı: #{grup.files.map(&:path).sort.join(', ')} · diller #{proje.root_object.known_regions.join(',')} · hedefler #{proje.targets.map(&:name).join(',')}"
