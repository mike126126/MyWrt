include $(TOPDIR)/rules.mk

PKG_NAME:=mywrt-core
PKG_VERSION:=$(if $(MYWRT_PKG_VERSION),$(MYWRT_PKG_VERSION),0.1.0_alpha1)
PKG_RELEASE:=$(if $(MYWRT_PKG_RELEASE),$(MYWRT_PKG_RELEASE),2)
PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=MyWrt Contributors

include $(INCLUDE_DIR)/package.mk

define Package/mywrt-core
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=1. Collections
  TITLE:=MyWrt core rpcd ucode extension, CLI, and transactional updater
  PKGARCH:=all
  DEPENDS:=+rpcd +rpcd-mod-ucode +ucode +ucode-mod-fs +luci-base
endef

define Package/mywrt-core/description
  Provides the MyWrt ubus/rpcd ucode extension (/usr/share/rpcd/ucode/mywrt),
  least-privilege ACL, transactional online update/rollback engine
  (/usr/libexec/mywrt/mywrt-updater), unified CLI (/usr/bin/mywrt), and trusted
  public signing keys.
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
endef

define Build/Configure
endef

define Build/Compile
endef

define Package/mywrt-core/install
	$(INSTALL_DIR) $(1)/usr/share/rpcd/ucode
	$(INSTALL_DATA) $(CURDIR)/files/usr/share/rpcd/ucode/mywrt $(1)/usr/share/rpcd/ucode/mywrt
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) $(CURDIR)/files/usr/share/rpcd/acl.d/mywrt-core.json $(1)/usr/share/rpcd/acl.d/mywrt-core.json
	$(INSTALL_DIR) $(1)/usr/libexec/mywrt
	$(INSTALL_BIN) $(CURDIR)/files/usr/libexec/mywrt/mywrt-updater $(1)/usr/libexec/mywrt/mywrt-updater
	$(INSTALL_DIR) $(1)/usr/bin
	$(INSTALL_BIN) $(CURDIR)/files/usr/bin/mywrt $(1)/usr/bin/mywrt
	$(INSTALL_DIR) $(1)/etc/mywrt/keys
	$(INSTALL_DATA) $(CURDIR)/files/etc/mywrt/keys/mywrt-dev-v1.apk.pub.pem $(1)/etc/mywrt/keys/mywrt-dev-v1.apk.pub.pem
	$(INSTALL_DATA) $(CURDIR)/files/etc/mywrt/keys/mywrt-dev-v1.usign.pub $(1)/etc/mywrt/keys/mywrt-dev-v1.usign.pub
endef

define Package/mywrt-core/postinst
#!/bin/sh
if [ -z "$${IPKG_INSTROOT}" ] && [ -x /etc/init.d/rpcd ]; then
	/etc/init.d/rpcd reload >/dev/null 2>&1 || true
fi
exit 0
endef

define Package/mywrt-core/postrm
#!/bin/sh
if [ -z "$${IPKG_INSTROOT}" ] && [ -x /etc/init.d/rpcd ]; then
	/etc/init.d/rpcd reload >/dev/null 2>&1 || true
fi
exit 0
endef

$(eval $(call BuildPackage,mywrt-core))
