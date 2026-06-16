package so.tita.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

@TableName("site_source")
public class SiteSource {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String name;
    private String baseUrl;
    private String searchUrl;
    private String searchPostData;
    private String ruleResultList;
    private String ruleResultCover;
    private String resultCoverPrefix;
    private String ruleResultLink;
    private String resultLinkPrefix;
    private String ruleResultTitle;
    private String ruleDetailCover;
    private String ruleDetailCoverPrefix;
    private String ruleDetailIntro;
    private String ruleChannelGroups;
    private String ruleEpList;
    private String ruleEpTitle;
    private String ruleEpLink;
    private String ruleEpLinkPrefix;
    private String ruleIndex1List;
    private String index1Title;
    private String ruleIndex2List;
    private String index2Title;
    private String ruleIndex3List;
    private String index3Title;
    private String ruleIndex4List;
    private String index4Title;
    private String ruleIndexLink;
    private String indexLinkPrefix;
    private String ruleIndexTitle;
    private String ruleIndexCover;
    private String indexCoverPrefix;
    private String ruleIndexActor;
    private String webIndexUrl;
    private String userAgent;
    private String reqType;
    private String reqCharset;
    private String htmlCharset;
    private Integer serialNumber;
    private Integer isDisable;
    private LocalDateTime createdAt;
    private String sourceType;
    private String apiDetailUrl;
    private String remoteConfigUrl;
    private String backupBaseUrl;

    // --- Getters and Setters ---

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getBaseUrl() { return baseUrl; }
    public void setBaseUrl(String baseUrl) { this.baseUrl = baseUrl; }

    public String getSearchUrl() { return searchUrl; }
    public void setSearchUrl(String searchUrl) { this.searchUrl = searchUrl; }

    public String getSearchPostData() { return searchPostData; }
    public void setSearchPostData(String searchPostData) { this.searchPostData = searchPostData; }

    public String getRuleResultList() { return ruleResultList; }
    public void setRuleResultList(String ruleResultList) { this.ruleResultList = ruleResultList; }

    public String getRuleResultCover() { return ruleResultCover; }
    public void setRuleResultCover(String ruleResultCover) { this.ruleResultCover = ruleResultCover; }

    public String getResultCoverPrefix() { return resultCoverPrefix; }
    public void setResultCoverPrefix(String resultCoverPrefix) { this.resultCoverPrefix = resultCoverPrefix; }

    public String getRuleResultLink() { return ruleResultLink; }
    public void setRuleResultLink(String ruleResultLink) { this.ruleResultLink = ruleResultLink; }

    public String getResultLinkPrefix() { return resultLinkPrefix; }
    public void setResultLinkPrefix(String resultLinkPrefix) { this.resultLinkPrefix = resultLinkPrefix; }

    public String getRuleResultTitle() { return ruleResultTitle; }
    public void setRuleResultTitle(String ruleResultTitle) { this.ruleResultTitle = ruleResultTitle; }

    public String getRuleDetailCover() { return ruleDetailCover; }
    public void setRuleDetailCover(String ruleDetailCover) { this.ruleDetailCover = ruleDetailCover; }

    public String getRuleDetailCoverPrefix() { return ruleDetailCoverPrefix; }
    public void setRuleDetailCoverPrefix(String ruleDetailCoverPrefix) { this.ruleDetailCoverPrefix = ruleDetailCoverPrefix; }

    public String getRuleDetailIntro() { return ruleDetailIntro; }
    public void setRuleDetailIntro(String ruleDetailIntro) { this.ruleDetailIntro = ruleDetailIntro; }

    public String getRuleChannelGroups() { return ruleChannelGroups; }
    public void setRuleChannelGroups(String ruleChannelGroups) { this.ruleChannelGroups = ruleChannelGroups; }

    public String getRuleEpList() { return ruleEpList; }
    public void setRuleEpList(String ruleEpList) { this.ruleEpList = ruleEpList; }

    public String getRuleEpTitle() { return ruleEpTitle; }
    public void setRuleEpTitle(String ruleEpTitle) { this.ruleEpTitle = ruleEpTitle; }

    public String getRuleEpLink() { return ruleEpLink; }
    public void setRuleEpLink(String ruleEpLink) { this.ruleEpLink = ruleEpLink; }

    public String getRuleEpLinkPrefix() { return ruleEpLinkPrefix; }
    public void setRuleEpLinkPrefix(String ruleEpLinkPrefix) { this.ruleEpLinkPrefix = ruleEpLinkPrefix; }

    public String getRuleIndex1List() { return ruleIndex1List; }
    public void setRuleIndex1List(String ruleIndex1List) { this.ruleIndex1List = ruleIndex1List; }

    public String getIndex1Title() { return index1Title; }
    public void setIndex1Title(String index1Title) { this.index1Title = index1Title; }

    public String getRuleIndex2List() { return ruleIndex2List; }
    public void setRuleIndex2List(String ruleIndex2List) { this.ruleIndex2List = ruleIndex2List; }

    public String getIndex2Title() { return index2Title; }
    public void setIndex2Title(String index2Title) { this.index2Title = index2Title; }

    public String getRuleIndex3List() { return ruleIndex3List; }
    public void setRuleIndex3List(String ruleIndex3List) { this.ruleIndex3List = ruleIndex3List; }

    public String getIndex3Title() { return index3Title; }
    public void setIndex3Title(String index3Title) { this.index3Title = index3Title; }

    public String getRuleIndex4List() { return ruleIndex4List; }
    public void setRuleIndex4List(String ruleIndex4List) { this.ruleIndex4List = ruleIndex4List; }

    public String getIndex4Title() { return index4Title; }
    public void setIndex4Title(String index4Title) { this.index4Title = index4Title; }

    public String getRuleIndexLink() { return ruleIndexLink; }
    public void setRuleIndexLink(String ruleIndexLink) { this.ruleIndexLink = ruleIndexLink; }

    public String getIndexLinkPrefix() { return indexLinkPrefix; }
    public void setIndexLinkPrefix(String indexLinkPrefix) { this.indexLinkPrefix = indexLinkPrefix; }

    public String getRuleIndexTitle() { return ruleIndexTitle; }
    public void setRuleIndexTitle(String ruleIndexTitle) { this.ruleIndexTitle = ruleIndexTitle; }

    public String getRuleIndexCover() { return ruleIndexCover; }
    public void setRuleIndexCover(String ruleIndexCover) { this.ruleIndexCover = ruleIndexCover; }

    public String getIndexCoverPrefix() { return indexCoverPrefix; }
    public void setIndexCoverPrefix(String indexCoverPrefix) { this.indexCoverPrefix = indexCoverPrefix; }

    public String getRuleIndexActor() { return ruleIndexActor; }
    public void setRuleIndexActor(String ruleIndexActor) { this.ruleIndexActor = ruleIndexActor; }

    public String getWebIndexUrl() { return webIndexUrl; }
    public void setWebIndexUrl(String webIndexUrl) { this.webIndexUrl = webIndexUrl; }

    public String getUserAgent() { return userAgent; }
    public void setUserAgent(String userAgent) { this.userAgent = userAgent; }

    public String getReqType() { return reqType; }
    public void setReqType(String reqType) { this.reqType = reqType; }

    public String getReqCharset() { return reqCharset; }
    public void setReqCharset(String reqCharset) { this.reqCharset = reqCharset; }

    public String getHtmlCharset() { return htmlCharset; }
    public void setHtmlCharset(String htmlCharset) { this.htmlCharset = htmlCharset; }

    public Integer getSerialNumber() { return serialNumber; }
    public void setSerialNumber(Integer serialNumber) { this.serialNumber = serialNumber; }

    public Integer getIsDisable() { return isDisable; }
    public void setIsDisable(Integer isDisable) { this.isDisable = isDisable; }

    public String getSourceType() { return sourceType; }
    public void setSourceType(String sourceType) { this.sourceType = sourceType; }

    public String getApiDetailUrl() { return apiDetailUrl; }
    public void setApiDetailUrl(String apiDetailUrl) { this.apiDetailUrl = apiDetailUrl; }

    public String getRemoteConfigUrl() { return remoteConfigUrl; }
    public void setRemoteConfigUrl(String remoteConfigUrl) { this.remoteConfigUrl = remoteConfigUrl; }

    public String getBackupBaseUrl() { return backupBaseUrl; }
    public void setBackupBaseUrl(String backupBaseUrl) { this.backupBaseUrl = backupBaseUrl; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
}
